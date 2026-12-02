import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { AttemptStatus, NotificationType, ScheduleStatus } from "@prisma/client";
import { prisma } from "@/lib/db";
import { finalizeAttemptAndEvaluate } from "@/lib/attempt-service";
import { logError, logInfo } from "@/lib/logger";

function getSweepSecret(): string {
  const secret = process.env.SWEEP_SECRET;
  if (!secret || secret.length < 16) {
    throw new Error("SWEEP_SECRET environment variable must be set (min 16 chars).");
  }
  return secret;
}

function secretsEqual(provided: string, expected: string): boolean {
  const a = crypto.createHash("sha256").update(provided).digest();
  const b = crypto.createHash("sha256").update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

/**
 * Layer-3 scheduled timer enforcement & reminder sweep (Architecture Section 10.4).
 * Protected by x-sweep-secret or Authorization: Bearer <SWEEP_SECRET>.
 */
export async function POST(request: NextRequest) {
  try {
    const expected = getSweepSecret();
    const headerSecret =
      request.headers.get("x-sweep-secret") ??
      request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ??
      "";

    if (!headerSecret || !secretsEqual(headerSecret, expected)) {
      return NextResponse.json({ error: "Unauthorized sweep caller" }, { status: 401 });
    }

    const now = new Date();

    // 1. Auto-submit overdue IN_PROGRESS attempts
    const overdue = await prisma.examAttempt.findMany({
      where: {
        status: AttemptStatus.IN_PROGRESS,
        expiresAt: { lte: now },
      },
      select: { id: true },
      take: 200,
    });

    let finalizedCount = 0;
    for (const att of overdue) {
      const res = await finalizeAttemptAndEvaluate(
        att.id,
        AttemptStatus.AUTO_SUBMITTED
      );
      if (res && !res.alreadySubmitted) {
        finalizedCount += 1;
      }
    }

    // 2. Generate 24h & 1h reminder notifications for upcoming schedules
    const in24Hours = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    const upcoming = await prisma.examSchedule.findMany({
      where: {
        status: { in: [ScheduleStatus.SCHEDULED, ScheduleStatus.ONGOING] },
        startTime: { gt: now, lte: in24Hours },
      },
      include: {
        exam: { select: { title: true } },
        eligibleCandidates: { select: { userId: true } },
      },
    });

    let remindersCreated = 0;
    for (const sched of upcoming) {
      const msUntilStart = sched.startTime.getTime() - now.getTime();
      const targetTypes: NotificationType[] = [];
      if (msUntilStart <= 24 * 60 * 60 * 1000) {
        targetTypes.push(NotificationType.REMINDER_24H);
      }
      if (msUntilStart <= 60 * 60 * 1000) {
        targetTypes.push(NotificationType.REMINDER_1H);
      }
      if (targetTypes.length === 0 || sched.eligibleCandidates.length === 0) continue;

      const existing = await prisma.notification.findMany({
        where: {
          scheduleId: sched.id,
          type: { in: targetTypes },
        },
        select: { userId: true, type: true },
      });
      const existingSet = new Set(existing.map((e) => `${e.userId}:${e.type}`));

      const batch: Array<{
        userId: string;
        scheduleId: string;
        title: string;
        message: string;
        type: NotificationType;
        link: string;
      }> = [];

      for (const ec of sched.eligibleCandidates) {
        for (const t of targetTypes) {
          if (existingSet.has(`${ec.userId}:${t}`)) continue;
          const is1h = t === NotificationType.REMINDER_1H;
          batch.push({
            userId: ec.userId,
            scheduleId: sched.id,
            title: `${is1h ? "1h" : "24h"} Reminder: ${sched.exam.title}`,
            message: `${sched.title} starts ${
              is1h ? "in less than 1 hour" : "within 24 hours"
            } (${sched.startTime.toLocaleString()}).`,
            type: t,
            link: `/exam/${sched.id}`,
          });
        }
      }

      if (batch.length > 0) {
        await prisma.notification.createMany({ data: batch });
        remindersCreated += batch.length;
      }
    }

    logInfo("internal_sweep_completed", {
      overdueChecked: overdue.length,
      finalizedCount,
      remindersCreated,
    });

    return NextResponse.json({
      finalizedCount,
      remindersCreated,
      ranAt: now.toISOString(),
    });
  } catch (error) {
    const referenceId = logError("internal_sweep_failed", error);
    return NextResponse.json(
      { error: "Internal sweep failed", referenceId },
      { status: 500 }
    );
  }
}
