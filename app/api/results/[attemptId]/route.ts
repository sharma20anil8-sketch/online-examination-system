import { NextRequest, NextResponse } from "next/server";
import { ActivityEventType, AttemptStatus, Role } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requireApiUser } from "@/lib/auth";
import { logActivity } from "@/lib/audit";
import {
  isResultReleasedToCandidate,
  sanitizeResultForCandidate,
  type QuestionScoreDetail,
} from "@/lib/evaluation";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ attemptId: string }> }
) {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  const { attemptId } = await context.params;
  const attempt = await prisma.examAttempt.findUnique({
    where: { id: attemptId },
    include: {
      user: { select: { id: true, name: true, email: true } },
      schedule: {
        include: {
          exam: {
            include: {
              examQuestions: {
                orderBy: { orderIndex: "asc" },
                include: { question: { include: { category: true } } },
              },
            },
          },
        },
      },
      responses: true,
      result: true,
      activityLogs: {
        orderBy: { createdAt: "desc" },
      },
    },
  });

  if (!attempt) {
    return NextResponse.json({ error: "Result not found" }, { status: 404 });
  }

  if (user.role === Role.CANDIDATE && attempt.userId !== user.id) {
    return NextResponse.json(
      { error: "Forbidden: cannot view another candidate's scorecard" },
      { status: 403 }
    );
  }

  if (
    user.role === Role.EXAMINER &&
    attempt.schedule.exam.createdById !== user.id
  ) {
    return NextResponse.json(
      { error: "Forbidden: cannot view results for another examiner's exam" },
      { status: 403 }
    );
  }

  if (attempt.status === AttemptStatus.IN_PROGRESS || !attempt.result) {
    return NextResponse.json(
      { error: "Result is not available until the attempt is submitted." },
      { status: 409 }
    );
  }

  // BR-13: Gate candidate result visibility by exam.resultRelease
  const now = new Date();
  if (
    user.role === Role.CANDIDATE &&
    !isResultReleasedToCandidate(
      attempt.schedule.exam.resultRelease,
      attempt.schedule.endTime,
      now
    )
  ) {
    return NextResponse.json(
      {
        error: `Results will be released after the schedule closes on ${attempt.schedule.endTime.toLocaleString()}.`,
        notReleasedYet: true,
      },
      { status: 403 }
    );
  }

  // SEC-11: Audit result access by staff
  if (user.role !== Role.CANDIDATE) {
    await logActivity({
      attemptId: attempt.id,
      userId: user.id,
      eventType: ActivityEventType.RESULT_ACCESSED,
      details: { candidateId: attempt.userId },
    }).catch(() => undefined);
  }

  const responseMap = new Map(
    attempt.responses.map((r) => [r.questionId, r.selectedOptionId])
  );
  const scoreMap = new Map(
    ((attempt.result.questionScores as unknown as QuestionScoreDetail[]) ?? []).map(
      (qs) => [qs.questionId, qs]
    )
  );

  const canSeeBreakdown =
    user.role !== Role.CANDIDATE || attempt.schedule.exam.allowAnswerReview;

  const breakdown = canSeeBreakdown
    ? attempt.schedule.exam.examQuestions.map((eq) => {
        const selectedOptionId = responseMap.get(eq.questionId) ?? null;
        const marks = eq.marksOverride ?? eq.question.marks;
        const negativeMarks = eq.negativeMarksOverride ?? eq.question.negativeMarks;
        const correctOpt = eq.correctOptionSnapshot ?? eq.question.correctOptionId;
        const storedScore = scoreMap.get(eq.questionId);
        const isCorrect =
          storedScore?.isCorrect ??
          (selectedOptionId !== null && selectedOptionId === correctOpt);
        const award =
          storedScore?.awardedMarks ??
          (selectedOptionId === null
            ? 0
            : isCorrect
              ? marks
              : attempt.schedule.exam.negativeMarkingEnabled
                ? -negativeMarks
                : 0);

        return {
          questionId: eq.questionId,
          statement: eq.statementSnapshot ?? eq.question.statement,
          type: eq.question.type,
          options: eq.optionsSnapshot ?? eq.question.options,
          correctOptionId: correctOpt,
          selectedOptionId,
          isCorrect,
          marks,
          negativeMarks,
          awardedMarks: award,
          category: eq.question.category.name,
        };
      })
    : [];

  return NextResponse.json(
    {
      scorecard: {
        attemptId: attempt.id,
        attemptNumber: attempt.attemptNumber,
        status: attempt.isAutoSubmitted ? "AUTO_SUBMITTED" : attempt.status,
        startedAt: attempt.startedAt,
        submittedAt: attempt.submittedAt,
        isFlagged: attempt.isFlagged,
        flagStatus: attempt.flagStatus,
        flagReviewNote: user.role === Role.CANDIDATE ? null : attempt.flagReviewNote,
        candidate: attempt.user,
        exam: {
          id: attempt.schedule.exam.id,
          title: attempt.schedule.exam.title,
          subject: attempt.schedule.exam.subject,
          durationMinutes: attempt.schedule.exam.durationMinutes,
          passMarks: attempt.schedule.exam.passMarks,
          negativeMarkingEnabled: attempt.schedule.exam.negativeMarkingEnabled,
          allowAnswerReview: attempt.schedule.exam.allowAnswerReview,
        },
        schedule: {
          id: attempt.schedule.id,
          title: attempt.schedule.title,
        },
        result:
          user.role === Role.CANDIDATE
            ? sanitizeResultForCandidate(attempt.result, {
                resultRelease: attempt.schedule.exam.resultRelease,
                scheduleEndTime: attempt.schedule.endTime,
                allowAnswerReview: attempt.schedule.exam.allowAnswerReview,
                now,
              })
            : attempt.result,
        breakdown,
        flaggedEvents:
          user.role === Role.CANDIDATE
            ? []
            : attempt.activityLogs.filter((l) =>
                [
                  "TAB_SWITCH",
                  "PAGE_LEAVE",
                  "COPY_PASTE",
                  "RIGHT_CLICK",
                  "FULLSCREEN_EXIT",
                  "FULLSCREEN_BLOCKED",
                ].includes(l.eventType)
              ),
      },
    },
    { headers: { "Cache-Control": "no-store, max-age=0" } }
  );
}
