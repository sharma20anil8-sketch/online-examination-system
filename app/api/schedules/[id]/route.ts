import { NextRequest, NextResponse } from "next/server";
import {
  ActivityEventType,
  AttemptStatus,
  NotificationType,
  Role,
  ScheduleStatus,
} from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireApiUser } from "@/lib/auth";
import { logActivity } from "@/lib/audit";
import {
  calculateAttemptExpiry,
  isResultReleasedToCandidate,
  sanitizeResultForCandidate,
} from "@/lib/evaluation";

const updateScheduleSchema = z.object({
  title: z.string().trim().min(3).max(150).optional(),
  startTime: z.string().optional(),
  endTime: z.string().optional(),
  status: z.enum(["SCHEDULED", "ONGOING", "COMPLETED", "CANCELLED"]).optional(),
  candidateIds: z.array(z.string().trim().min(1)).optional(),
});

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  const { id } = await context.params;
  const schedule = await prisma.examSchedule.findUnique({
    where: { id },
    select: {
      id: true,
      title: true,
      startTime: true,
      endTime: true,
      status: true,
      createdById: true,
      exam: {
        select: {
          id: true,
          createdById: true,
          title: true,
          description: true,
          subject: true,
          instructions: true,
          durationMinutes: true,
          totalMarks: true,
          passMarks: true,
          passingPercentage: true,
          negativeMarkingEnabled: true,
          negativeMarkingMode: true,
          uniformNegativeMarks: true,
          resultRelease: true,
          allowAnswerReview: true,
          requireFullscreen: true,
          _count: { select: { examQuestions: true } },
        },
      },
      eligibleCandidates:
        user.role === Role.CANDIDATE
          ? { where: { userId: user.id }, select: { maxAttempts: true } }
          : {
              include: {
                user: { select: { id: true, name: true, email: true } },
              },
            },
      attempts:
        user.role === Role.CANDIDATE
          ? {
              where: { userId: user.id },
              orderBy: { attemptNumber: "desc" },
              select: {
                id: true,
                attemptNumber: true,
                status: true,
                startedAt: true,
                expiresAt: true,
                submittedAt: true,
                result: true,
              },
            }
          : {
              orderBy: { startedAt: "desc" },
              include: {
                user: { select: { id: true, name: true, email: true } },
                result: true,
              },
            },
    },
  });

  if (!schedule) {
    return NextResponse.json({ error: "Schedule not found" }, { status: 404 });
  }

  if (
    user.role === Role.EXAMINER &&
    schedule.createdById !== user.id &&
    schedule.exam.createdById !== user.id
  ) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  if (
    user.role === Role.CANDIDATE &&
    schedule.eligibleCandidates.length === 0
  ) {
    return NextResponse.json(
      { error: "You are not eligible for this exam schedule." },
      { status: 403 }
    );
  }

  // BR-13: Gate candidate result on lobby if AFTER_SCHEDULE_END and strip answer keys when allowAnswerReview is false
  if (user.role === Role.CANDIDATE) {
    const now = new Date();
    const released = isResultReleasedToCandidate(
      schedule.exam.resultRelease,
      schedule.endTime,
      now
    );
    return NextResponse.json({
      schedule: {
        ...schedule,
        attempts: schedule.attempts.map((a) => ({
          ...a,
          resultReleased: released,
          result: sanitizeResultForCandidate(a.result, {
            resultRelease: schedule.exam.resultRelease,
            scheduleEndTime: schedule.endTime,
            allowAnswerReview: schedule.exam.allowAnswerReview,
            now,
          }),
        })),
      },
    });
  }

  return NextResponse.json({ schedule });
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireApiUser([Role.ADMIN, Role.EXAMINER]);
  if (errorResponse) return errorResponse;

  const { id } = await context.params;
  try {
    const existing = await prisma.examSchedule.findUnique({
      where: { id },
      include: {
        exam: { select: { title: true, createdById: true, durationMinutes: true } },
        eligibleCandidates: { select: { userId: true } },
      },
    });
    if (!existing) {
      return NextResponse.json({ error: "Schedule not found" }, { status: 404 });
    }
    if (
      user.role === Role.EXAMINER &&
      existing.createdById !== user.id &&
      existing.exam.createdById !== user.id
    ) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const body = await request.json();
    const parsed = updateScheduleSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid schedule update" },
        { status: 400 }
      );
    }

    const now = new Date();
    const hasStarted = now >= existing.startTime;

    // FR-SC-04: After start time, only endTime may be extended (and cancellation allowed before Completed)
    if (hasStarted) {
      if (parsed.data.title && parsed.data.title !== existing.title) {
        return NextResponse.json(
          { error: "Schedule title cannot be changed after the start time (FR-SC-04)." },
          { status: 409 }
        );
      }
      if (
        parsed.data.startTime &&
        new Date(parsed.data.startTime).getTime() !== existing.startTime.getTime()
      ) {
        return NextResponse.json(
          { error: "Start time cannot be changed after the schedule has started (FR-SC-04)." },
          { status: 409 }
        );
      }
      if (parsed.data.candidateIds) {
        return NextResponse.json(
          { error: "Eligible candidates cannot be modified after the schedule has started." },
          { status: 409 }
        );
      }
      if (parsed.data.endTime) {
        const proposedEnd = new Date(parsed.data.endTime);
        if (proposedEnd.getTime() < existing.endTime.getTime()) {
          return NextResponse.json(
            { error: "After start time, the end time may only be extended, not shortened." },
            { status: 400 }
          );
        }
      }
    }

    if (
      parsed.data.status === ScheduleStatus.CANCELLED &&
      existing.status === ScheduleStatus.COMPLETED
    ) {
      return NextResponse.json(
        { error: "Completed schedules cannot be cancelled." },
        { status: 409 }
      );
    }

    const nextStart = parsed.data.startTime
      ? new Date(parsed.data.startTime)
      : existing.startTime;
    const nextEnd = parsed.data.endTime
      ? new Date(parsed.data.endTime)
      : existing.endTime;

    if (
      Number.isNaN(nextStart.getTime()) ||
      Number.isNaN(nextEnd.getTime()) ||
      nextEnd <= nextStart
    ) {
      return NextResponse.json(
        { error: "End time must be valid and after start time." },
        { status: 400 }
      );
    }

    const updated = await prisma.$transaction(async (tx) => {
      if (!hasStarted && parsed.data.candidateIds) {
        const uniqueIds = Array.from(new Set(parsed.data.candidateIds));
        const currentIds = new Set(existing.eligibleCandidates.map((c) => c.userId));
        const toAdd = uniqueIds.filter((uid) => !currentIds.has(uid));
        const toRemove = Array.from(currentIds).filter(
          (uid) => !uniqueIds.includes(uid)
        );

        if (toRemove.length > 0) {
          await tx.eligibleCandidate.deleteMany({
            where: { scheduleId: id, userId: { in: toRemove } },
          });
        }
        if (toAdd.length > 0) {
          await tx.eligibleCandidate.createMany({
            data: toAdd.map((userId) => ({
              scheduleId: id,
              userId,
              maxAttempts: 1,
            })),
            skipDuplicates: true,
          });
        }
      }

      const sch = await tx.examSchedule.update({
        where: { id },
        data: {
          ...(parsed.data.title !== undefined ? { title: parsed.data.title } : {}),
          ...(parsed.data.startTime !== undefined ? { startTime: nextStart } : {}),
          ...(parsed.data.endTime !== undefined ? { endTime: nextEnd } : {}),
          ...(parsed.data.status !== undefined
            ? { status: parsed.data.status as ScheduleStatus }
            : {}),
        },
        include: {
          eligibleCandidates: { select: { userId: true } },
        },
      });

      // EC-09: Extending endTime updates in-progress attempts' deadlines per BR-03
      if (nextEnd.getTime() > existing.endTime.getTime()) {
        const inProgress = await tx.examAttempt.findMany({
          where: { scheduleId: id, status: AttemptStatus.IN_PROGRESS },
          select: { id: true, startedAt: true },
        });
        for (const att of inProgress) {
          const newDeadline = calculateAttemptExpiry(
            att.startedAt,
            existing.exam.durationMinutes,
            nextEnd
          );
          await tx.examAttempt.update({
            where: { id: att.id },
            data: { expiresAt: newDeadline },
          });
        }
      }

      return sch;
    });

    const recipientIds = updated.eligibleCandidates.map((c) => c.userId);
    const isCancelled = updated.status === ScheduleStatus.CANCELLED;

    await Promise.all([
      logActivity({
        userId: user.id,
        eventType: ActivityEventType.SCHEDULE_UPDATED,
        details: { scheduleId: id, status: updated.status },
      }),
      recipientIds.length > 0
        ? prisma.notification.createMany({
            data: recipientIds.map((userId) => ({
              userId,
              scheduleId: id,
              title: isCancelled
                ? `Exam Cancelled: ${updated.title}`
                : `Schedule Updated: ${updated.title}`,
              message: isCancelled
                ? `${existing.exam.title} schedule has been cancelled.`
                : `${existing.exam.title} window is now ${nextStart.toLocaleString()} – ${nextEnd.toLocaleString()}.`,
              type: isCancelled
                ? NotificationType.EXAM_CANCELLED
                : NotificationType.SCHEDULE_UPDATED,
              link: `/exam/${id}`,
            })),
          })
        : Promise.resolve(),
    ]);

    return NextResponse.json({ schedule: updated });
  } catch (error) {
    console.error("Update schedule error:", error);
    return NextResponse.json({ error: "Failed to update schedule" }, { status: 500 });
  }
}

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireApiUser([Role.ADMIN, Role.EXAMINER]);
  if (errorResponse) return errorResponse;

  const { id } = await context.params;
  const existing = await prisma.examSchedule.findUnique({
    where: { id },
    include: { exam: { select: { createdById: true } } },
  });
  if (!existing) {
    return NextResponse.json({ error: "Schedule not found" }, { status: 404 });
  }
  if (
    user.role === Role.EXAMINER &&
    existing.createdById !== user.id &&
    existing.exam.createdById !== user.id
  ) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const attemptCount = await prisma.examAttempt.count({ where: { scheduleId: id } });
  if (attemptCount > 0) {
    return NextResponse.json(
      { error: "Cannot delete a schedule with existing attempts. Cancel it instead." },
      { status: 409 }
    );
  }

  await prisma.examSchedule.delete({ where: { id } });
  return NextResponse.json({ deleted: true });
}
