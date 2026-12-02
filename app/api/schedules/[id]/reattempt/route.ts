import { NextRequest, NextResponse } from "next/server";
import { ActivityEventType, NotificationType, Role } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireApiUser } from "@/lib/auth";
import { logActivity } from "@/lib/audit";

const reattemptSchema = z.object({
  userId: z.string().trim().min(1),
});

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { user: actor, errorResponse } = await requireApiUser([
    Role.ADMIN,
    Role.EXAMINER,
  ]);
  if (errorResponse) return errorResponse;

  const { id: scheduleId } = await context.params;
  try {
    const body = await request.json();
    const parsed = reattemptSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Candidate userId is required" }, { status: 400 });
    }

    const eligibility = await prisma.eligibleCandidate.findUnique({
      where: {
        scheduleId_userId: {
          scheduleId,
          userId: parsed.data.userId,
        },
      },
      include: {
        schedule: {
          select: {
            title: true,
            createdById: true,
            exam: { select: { createdById: true } },
          },
        },
      },
    });

    if (!eligibility) {
      return NextResponse.json(
        { error: "Candidate is not assigned to this schedule." },
        { status: 404 }
      );
    }

    if (
      actor.role === Role.EXAMINER &&
      eligibility.schedule.createdById !== actor.id &&
      eligibility.schedule.exam.createdById !== actor.id
    ) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const updated = await prisma.eligibleCandidate.update({
      where: { id: eligibility.id },
      data: { maxAttempts: { increment: 1 } },
    });

    await Promise.all([
      logActivity({
        userId: actor.id,
        eventType: ActivityEventType.REATTEMPT_GRANTED,
        details: {
          scheduleId,
          candidateId: parsed.data.userId,
          newMaxAttempts: updated.maxAttempts,
        },
      }),
      prisma.notification.create({
        data: {
          userId: parsed.data.userId,
          scheduleId,
          title: `Re-attempt Granted: ${eligibility.schedule.title}`,
          message: `You have been granted an additional attempt (max ${updated.maxAttempts}).`,
          type: NotificationType.REATTEMPT_GRANTED,
          link: `/exam/${scheduleId}`,
        },
      }),
    ]);

    return NextResponse.json({ eligibility: updated });
  } catch (error) {
    console.error("Grant reattempt error:", error);
    return NextResponse.json({ error: "Failed to grant re-attempt" }, { status: 500 });
  }
}
