import { NextRequest, NextResponse } from "next/server";
import { AttemptStatus, Role } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requireApiUser } from "@/lib/auth";
import {
  deterministicShuffle,
  getRemainingSeconds,
  isResultReleasedToCandidate,
  sanitizeResultForCandidate,
} from "@/lib/evaluation";
import { finalizeAttemptAndEvaluate } from "@/lib/attempt-service";

interface StoredOption {
  id: string;
  text: string;
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ attemptId: string }> }
) {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  const { attemptId } = await context.params;
  const takeover = new URL(request.url).searchParams.get("takeover") === "true";

  let attempt = await prisma.examAttempt.findUnique({
    where: { id: attemptId },
    include: {
      schedule: {
        include: {
          exam: {
            include: {
              examQuestions: {
                orderBy: { orderIndex: "asc" },
                include: {
                  question: {
                    select: {
                      id: true,
                      statement: true,
                      type: true,
                      options: true,
                      difficulty: true,
                      marks: true,
                      negativeMarks: true,
                      category: { select: { name: true, subject: true, topic: true } },
                    },
                  },
                },
              },
            },
          },
        },
      },
      responses: true,
      result: true,
    },
  });

  if (!attempt) {
    return NextResponse.json({ error: "Attempt not found" }, { status: 404 });
  }

  if (user.role === Role.CANDIDATE && attempt.userId !== user.id) {
    return NextResponse.json(
      { error: "Forbidden: cannot access another candidate's attempt" },
      { status: 403 }
    );
  }
  if (
    user.role === Role.EXAMINER &&
    attempt.schedule.exam.createdById !== user.id
  ) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const now = new Date();
  if (attempt.status === AttemptStatus.IN_PROGRESS && now >= attempt.expiresAt) {
    await finalizeAttemptAndEvaluate(attempt.id, AttemptStatus.AUTO_SUBMITTED);
    attempt = await prisma.examAttempt.findUnique({
      where: { id: attemptId },
      include: {
        schedule: {
          include: {
            exam: {
              include: {
                examQuestions: {
                  orderBy: { orderIndex: "asc" },
                  include: {
                    question: {
                      select: {
                        id: true,
                        statement: true,
                        type: true,
                        options: true,
                        difficulty: true,
                        marks: true,
                        negativeMarks: true,
                        category: { select: { name: true, subject: true, topic: true } },
                      },
                    },
                  },
                },
              },
            },
          },
        },
        responses: true,
        result: true,
      },
    });
    if (!attempt) {
      return NextResponse.json({ error: "Attempt not found" }, { status: 404 });
    }
  }

  if (
    user.role === Role.CANDIDATE &&
    attempt.status === AttemptStatus.IN_PROGRESS &&
    takeover &&
    attempt.activeSessionId !== user.sessionId
  ) {
    await prisma.examAttempt.update({
      where: { id: attempt.id },
      data: { activeSessionId: user.sessionId },
    });
    attempt.activeSessionId = user.sessionId;
  }

  const remainingSeconds =
    attempt.status === AttemptStatus.IN_PROGRESS
      ? getRemainingSeconds(attempt.expiresAt, new Date())
      : 0;

  const exam = attempt.schedule.exam;
  const rawQuestions = exam.examQuestions.map((eq) => {
    const rawOpts =
      ((eq.optionsSnapshot ?? eq.question.options) as unknown as StoredOption[]) ?? [];
    const options = exam.shuffleOptions
      ? deterministicShuffle(rawOpts, `${attempt!.id}:${eq.questionId}`)
      : rawOpts;

    return {
      questionId: eq.questionId,
      orderIndex: eq.orderIndex,
      statement: eq.statementSnapshot ?? eq.question.statement,
      type: eq.question.type,
      options,
      difficulty: eq.question.difficulty,
      marks: eq.marksOverride ?? eq.question.marks,
      negativeMarks:
        exam.negativeMarkingMode === "OFF" || !exam.negativeMarkingEnabled
          ? 0
          : exam.negativeMarkingMode === "UNIFORM"
            ? exam.uniformNegativeMarks
            : eq.negativeMarksOverride ?? eq.question.negativeMarks,
      category: eq.question.category,
    };
  });

  const questions = exam.shuffleQuestions
    ? deterministicShuffle(rawQuestions, attempt.id)
    : rawQuestions;

  const sessionMoved =
    user.role === Role.CANDIDATE &&
    attempt.status === AttemptStatus.IN_PROGRESS &&
    Boolean(attempt.activeSessionId) &&
    attempt.activeSessionId !== user.sessionId;

  const responseNow = new Date();
  const resultReleased =
    user.role !== Role.CANDIDATE ||
    isResultReleasedToCandidate(
      exam.resultRelease,
      attempt.schedule.endTime,
      responseNow
    );
  const filteredResult =
    user.role === Role.CANDIDATE
      ? sanitizeResultForCandidate(attempt.result, {
          resultRelease: exam.resultRelease,
          scheduleEndTime: attempt.schedule.endTime,
          allowAnswerReview: exam.allowAnswerReview,
          now: responseNow,
        })
      : attempt.result;

  return NextResponse.json(
    {
      attempt: {
        id: attempt.id,
        scheduleId: attempt.scheduleId,
        scheduleTitle: attempt.schedule.title,
        attemptNumber: attempt.attemptNumber,
        status: attempt.status,
        isAutoSubmitted: attempt.isAutoSubmitted,
        startedAt: attempt.startedAt,
        expiresAt: attempt.expiresAt,
        submittedAt: attempt.submittedAt,
        lastViewedQuestionIndex: attempt.lastViewedQuestionIndex,
        sessionMoved,
        serverNow: responseNow.toISOString(),
        remainingSeconds,
        exam: {
          id: exam.id,
          title: exam.title,
          subject: exam.subject,
          instructions: exam.instructions,
          durationMinutes: exam.durationMinutes,
          totalMarks: exam.totalMarks,
          negativeMarkingEnabled: exam.negativeMarkingEnabled,
          negativeMarkingMode: exam.negativeMarkingMode,
          requireFullscreen: exam.requireFullscreen,
          resultRelease: exam.resultRelease,
          allowAnswerReview: exam.allowAnswerReview,
        },
        questions,
        responses: attempt.responses.map((r) => ({
          questionId: r.questionId,
          selectedOptionId: r.selectedOptionId,
          markedForReview: r.markedForReview,
          clientSeq: r.clientSeq,
          updatedAt: r.updatedAt,
        })),
        resultReleased,
        result: filteredResult,
      },
    },
    { headers: { "Cache-Control": "no-store, max-age=0" } }
  );
}
