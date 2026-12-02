import { NextRequest, NextResponse } from "next/server";
import { AttemptStatus, Role } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requireApiUser } from "@/lib/auth";
import { saveResponseSchema } from "@/lib/validation";
import {
  getRemainingSeconds,
  isResultReleasedToCandidate,
  sanitizeResultForCandidate,
} from "@/lib/evaluation";
import { finalizeAttemptAndEvaluate } from "@/lib/attempt-service";
import { checkRateLimit } from "@/lib/rate-limit";

interface StoredOption {
  id: string;
  text: string;
}

export async function PUT(
  request: NextRequest,
  context: { params: Promise<{ attemptId: string }> }
) {
  const { user, errorResponse } = await requireApiUser([Role.CANDIDATE]);
  if (errorResponse) return errorResponse;

  const rl = checkRateLimit(`save:${user.id}`, 300, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Rate limit exceeded for response saving" },
      { status: 429 }
    );
  }

  const { attemptId } = await context.params;
  try {
    const body = await request.json();
    const parsed = saveResponseSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid response payload" },
        { status: 400 }
      );
    }

    const attempt = await prisma.examAttempt.findUnique({
      where: { id: attemptId },
      include: {
        schedule: {
          include: {
            exam: {
              include: {
                examQuestions: {
                  where: { questionId: parsed.data.questionId },
                  include: { question: { select: { id: true, options: true } } },
                },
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
      return NextResponse.json(
        { error: "Forbidden: cannot modify another candidate's attempt" },
        { status: 403 }
      );
    }

    if (attempt.status !== AttemptStatus.IN_PROGRESS) {
      return NextResponse.json(
        { error: "This exam attempt has already been submitted." },
        { status: 409 }
      );
    }

    // FR-AS-08: Single active writer session check
    if (attempt.activeSessionId && attempt.activeSessionId !== user.sessionId) {
      return NextResponse.json(
        {
          error: "Session moved to another tab or device.",
          sessionMoved: true,
        },
        { status: 409 }
      );
    }

    const now = new Date();
    if (now > attempt.expiresAt) {
      const finalized = await finalizeAttemptAndEvaluate(
        attempt.id,
        AttemptStatus.AUTO_SUBMITTED
      );
      const filterTime = new Date();
      const resultReleased = isResultReleasedToCandidate(
        attempt.schedule.exam.resultRelease,
        attempt.schedule.endTime,
        filterTime
      );
      const safeResult = sanitizeResultForCandidate(finalized?.result ?? null, {
        resultRelease: attempt.schedule.exam.resultRelease,
        scheduleEndTime: attempt.schedule.endTime,
        allowAnswerReview: attempt.schedule.exam.allowAnswerReview,
        now: filterTime,
      });
      return NextResponse.json(
        {
          error: "Time expired. Your saved answers were auto-submitted.",
          autoSubmitted: true,
          resultReleased,
          result: safeResult,
        },
        { status: 410 }
      );
    }

    const examQuestion = attempt.schedule.exam.examQuestions[0];
    if (!examQuestion) {
      return NextResponse.json(
        { error: "Question does not belong to this exam." },
        { status: 400 }
      );
    }

    if (parsed.data.selectedOptionId !== null) {
      const options =
        ((examQuestion.optionsSnapshot ??
          examQuestion.question.options) as unknown as StoredOption[]) ?? [];
      if (!options.some((o) => o.id === parsed.data.selectedOptionId)) {
        return NextResponse.json(
          { error: "Selected option is invalid for this question." },
          { status: 400 }
        );
      }
    }

    // FR-AS-03: Ignore out-of-order saves whose clientSeq is older than stored
    const existingResponse = await prisma.candidateResponse.findUnique({
      where: {
        attemptId_questionId: {
          attemptId: attempt.id,
          questionId: parsed.data.questionId,
        },
      },
    });

    if (
      existingResponse &&
      parsed.data.clientSeq > 0 &&
      parsed.data.clientSeq <= existingResponse.clientSeq
    ) {
      return NextResponse.json({
        ignoredStale: true,
        response: existingResponse,
        remainingSeconds: getRemainingSeconds(attempt.expiresAt, new Date()),
        savedAt: now.toISOString(),
      });
    }

    const saved = await prisma.$transaction(async (tx) => {
      if (parsed.data.lastViewedQuestionIndex !== undefined) {
        await tx.examAttempt.update({
          where: { id: attempt.id },
          data: { lastViewedQuestionIndex: parsed.data.lastViewedQuestionIndex },
        });
      }

      return tx.candidateResponse.upsert({
        where: {
          attemptId_questionId: {
            attemptId: attempt.id,
            questionId: parsed.data.questionId,
          },
        },
        update: {
          selectedOptionId: parsed.data.selectedOptionId,
          ...(parsed.data.markedForReview !== undefined
            ? { markedForReview: parsed.data.markedForReview }
            : {}),
          clientSeq: parsed.data.clientSeq,
          answeredAt: parsed.data.selectedOptionId ? now : null,
        },
        create: {
          attemptId: attempt.id,
          questionId: parsed.data.questionId,
          selectedOptionId: parsed.data.selectedOptionId,
          markedForReview: parsed.data.markedForReview ?? false,
          clientSeq: parsed.data.clientSeq,
          answeredAt: parsed.data.selectedOptionId ? now : null,
        },
      });
    });

    return NextResponse.json({
      response: saved,
      remainingSeconds: getRemainingSeconds(attempt.expiresAt, new Date()),
      savedAt: now.toISOString(),
    });
  } catch (error) {
    console.error("Save response error:", error);
    return NextResponse.json({ error: "Failed to save response" }, { status: 500 });
  }
}
