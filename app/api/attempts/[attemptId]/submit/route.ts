import { NextRequest, NextResponse } from "next/server";
import { AttemptStatus, Role } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requireApiUser } from "@/lib/auth";
import { finalizeAttemptAndEvaluate } from "@/lib/attempt-service";
import {
  isResultReleasedToCandidate,
  sanitizeResultForCandidate,
} from "@/lib/evaluation";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ attemptId: string }> }
) {
  const { user, errorResponse } = await requireApiUser([Role.CANDIDATE]);
  if (errorResponse) return errorResponse;

  const { attemptId } = await context.params;
  try {
    const body = await request.json().catch(() => ({}));
    const isAuto = Boolean((body as { auto?: boolean }).auto);

    const attempt = await prisma.examAttempt.findUnique({
      where: { id: attemptId },
      select: {
        id: true,
        userId: true,
        expiresAt: true,
        status: true,
        schedule: {
          select: {
            endTime: true,
            exam: {
              select: {
                resultRelease: true,
                allowAnswerReview: true,
              },
            },
          },
        },
      },
    });

    if (!attempt) {
      return NextResponse.json({ error: "Attempt not found" }, { status: 404 });
    }

    if (attempt.userId !== user.id) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const now = new Date();
    const pastGrace = now.getTime() > attempt.expiresAt.getTime() + 5000;
    const targetStatus =
      isAuto || pastGrace
        ? AttemptStatus.AUTO_SUBMITTED
        : AttemptStatus.SUBMITTED;

    const outcome = await finalizeAttemptAndEvaluate(attemptId, targetStatus);
    if (!outcome) {
      return NextResponse.json({ error: "Attempt not found" }, { status: 404 });
    }

    const filterTime = new Date();
    const resultReleased = isResultReleasedToCandidate(
      attempt.schedule.exam.resultRelease,
      attempt.schedule.endTime,
      filterTime
    );
    const safeResult = sanitizeResultForCandidate(outcome.result, {
      resultRelease: attempt.schedule.exam.resultRelease,
      scheduleEndTime: attempt.schedule.endTime,
      allowAnswerReview: attempt.schedule.exam.allowAnswerReview,
      now: filterTime,
    });

    if (!isAuto && pastGrace) {
      return NextResponse.json(
        {
          error: "Time expired. Only responses saved before the deadline were evaluated.",
          timeExpired: true,
          attemptId,
          status: outcome.status,
          resultReleased,
          result: safeResult,
        },
        { status: 410 }
      );
    }

    return NextResponse.json({
      attemptId,
      status: outcome.status,
      alreadySubmitted: outcome.alreadySubmitted,
      resultReleased,
      result: safeResult,
    });
  } catch (error) {
    console.error("Submit attempt error:", error);
    return NextResponse.json({ error: "Failed to submit exam" }, { status: 500 });
  }
}
