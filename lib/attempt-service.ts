import {
  ActivityEventType,
  AttemptStatus,
  ExamStatus,
  NotificationType,
  Prisma,
  ScheduleStatus,
} from "@prisma/client";
import { prisma } from "@/lib/db";
import {
  calculateAttemptExpiry,
  evaluateAttemptResponses,
} from "@/lib/evaluation";

/**
 * Serializes concurrent attempt-start requests for the same (scheduleId, userId)
 * using a PostgreSQL row-level FOR UPDATE lock on EligibleCandidate so simultaneous
 * requests cannot allocate duplicate attempt numbers or exceed maxAttempts.
 */
export async function startOrResumeAttemptInTx(
  tx: Prisma.TransactionClient,
  params: {
    scheduleId: string;
    userId: string;
    sessionId: string;
    now?: Date;
  }
) {
  const { scheduleId, userId, sessionId } = params;
  const now = params.now ?? new Date();

  const schedule = await tx.examSchedule.findUnique({
    where: { id: scheduleId },
    include: { exam: true },
  });

  if (!schedule || schedule.status === ScheduleStatus.CANCELLED) {
    return { error: "Exam schedule not found or cancelled.", status: 404 as const };
  }

  if (schedule.exam.status !== ExamStatus.PUBLISHED) {
    return { error: "Exam is not published.", status: 403 as const };
  }

  // Row-level lock on EligibleCandidate serializes concurrent starts per candidate & schedule
  const lockedEligibility = await tx.$queryRaw<
    Array<{ id: string; maxAttempts: number }>
  >`
    SELECT "id", "maxAttempts"
    FROM "EligibleCandidate"
    WHERE "scheduleId" = ${schedule.id}
      AND "userId" = ${userId}
    FOR UPDATE
  `;

  const eligibility = lockedEligibility[0];
  if (!eligibility) {
    return {
      error: "You are not eligible to attempt this scheduled exam.",
      status: 403 as const,
    };
  }

  const existingAttempts = await tx.examAttempt.findMany({
    where: { scheduleId: schedule.id, userId },
    orderBy: { attemptNumber: "desc" },
  });

  const activeAttempt = existingAttempts.find(
    (a) => a.status === AttemptStatus.IN_PROGRESS
  );

  if (activeAttempt) {
    if (now < activeAttempt.expiresAt) {
      // FR-AS-08: Newer session takes over active writer lock
      if (activeAttempt.activeSessionId !== sessionId) {
        await tx.examAttempt.update({
          where: { id: activeAttempt.id },
          data: { activeSessionId: sessionId },
        });
      }
      return { attempt: activeAttempt, resumed: true, status: 200 as const };
    }
    await finalizeAttemptInTx(
      tx,
      activeAttempt.id,
      AttemptStatus.AUTO_SUBMITTED
    );
  }

  if (now < schedule.startTime) {
    return {
      error: "This exam has not started yet. Questions remain locked until the start time.",
      status: 403 as const,
    };
  }

  if (now > schedule.endTime || schedule.status === ScheduleStatus.COMPLETED) {
    return {
      error: "The availability window for this exam has ended.",
      status: 403 as const,
    };
  }

  if (existingAttempts.length >= eligibility.maxAttempts) {
    return {
      error: "You have already attempted this exam",
      status: 409 as const,
    };
  }

  const nextAttemptNumber = (existingAttempts[0]?.attemptNumber ?? 0) + 1;
  const expiresAt = calculateAttemptExpiry(
    now,
    schedule.exam.durationMinutes,
    schedule.endTime
  );

  const attempt = await tx.examAttempt.create({
    data: {
      scheduleId: schedule.id,
      userId,
      attemptNumber: nextAttemptNumber,
      status: AttemptStatus.IN_PROGRESS,
      startedAt: now,
      expiresAt,
      activeSessionId: sessionId,
    },
  });

  await tx.activityLog.create({
    data: {
      attemptId: attempt.id,
      userId,
      eventType: ActivityEventType.EXAM_STARTED,
      details: {
        scheduleId: schedule.id,
        attemptNumber: attempt.attemptNumber,
      },
    },
  });

  return { attempt, resumed: false, status: 201 as const };
}

/**
 * Atomically transitions an IN_PROGRESS attempt to EVALUATED (with isAutoSubmitted flag)
 * and evaluates responses into a persisted Result in one transaction (FR-EV-01..06, FR-AS-06).
 */
export async function finalizeAttemptInTx(
  tx: Prisma.TransactionClient,
  attemptId: string,
  targetStatus: "SUBMITTED" | "AUTO_SUBMITTED"
) {
  const attempt = await tx.examAttempt.findUnique({
    where: { id: attemptId },
    include: {
      schedule: {
        include: {
          exam: {
            include: {
              examQuestions: {
                orderBy: { orderIndex: "asc" },
                include: { question: true },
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
    return null;
  }

  const now = new Date();
  const isAuto = targetStatus === "AUTO_SUBMITTED";
  const effectiveSubmitTime =
    isAuto && attempt.expiresAt < now ? attempt.expiresAt : now;

  // Claim IN_PROGRESS atomically so concurrent submits produce exactly one Result (FR-AS-06)
  const claimed = await tx.examAttempt.updateMany({
    where: {
      id: attemptId,
      status: AttemptStatus.IN_PROGRESS,
    },
    data: {
      status: AttemptStatus.EVALUATED,
      isAutoSubmitted: isAuto,
      submittedAt: effectiveSubmitTime,
    },
  });

  if (claimed.count === 0) {
    const persistedAttempt = await tx.examAttempt.findUnique({
      where: { id: attemptId },
      select: {
        status: true,
        isAutoSubmitted: true,
        result: true,
      },
    });
    if (!persistedAttempt) {
      return null;
    }
    return {
      alreadySubmitted: true,
      status: persistedAttempt.isAutoSubmitted
        ? AttemptStatus.AUTO_SUBMITTED
        : persistedAttempt.status,
      result: persistedAttempt.result,
    };
  }

  const exam = attempt.schedule.exam;
  const summary = evaluateAttemptResponses({
    questions: exam.examQuestions.map((eq) => ({
      questionId: eq.questionId,
      marks: eq.marksOverride ?? eq.question.marks,
      negativeMarks: eq.negativeMarksOverride ?? eq.question.negativeMarks,
      correctOptionId: eq.correctOptionSnapshot ?? eq.question.correctOptionId,
    })),
    responses: attempt.responses.map((r) => ({
      questionId: r.questionId,
      selectedOptionId: r.selectedOptionId,
    })),
    negativeMarkingEnabled: exam.negativeMarkingEnabled,
    negativeMarkingMode: exam.negativeMarkingMode,
    uniformNegativeMarks: exam.uniformNegativeMarks,
    allowNegativeTotal: exam.allowNegativeTotal,
    totalMarks: exam.totalMarks,
    passMarks: exam.passMarks,
    passingPercentage: exam.passingPercentage,
  });

  const result = await tx.result.upsert({
    where: { attemptId },
    update: {},
    create: {
      attemptId,
      totalMarks: summary.totalMarks,
      obtainedMarks: summary.obtainedMarks,
      percentage: summary.percentage,
      correctCount: summary.correctCount,
      incorrectCount: summary.incorrectCount,
      unansweredCount: summary.unansweredCount,
      passed: summary.passed,
      questionScores: summary.questionScores as unknown as Prisma.InputJsonValue,
      evaluatedAt: now,
    },
  });

  await tx.activityLog.create({
    data: {
      attemptId,
      userId: attempt.userId,
      eventType: isAuto
        ? ActivityEventType.EXAM_AUTO_SUBMITTED
        : ActivityEventType.EXAM_SUBMITTED,
      details: {
        scheduleId: attempt.scheduleId,
        obtainedMarks: result.obtainedMarks,
        totalMarks: result.totalMarks,
      },
    },
  });

  await tx.notification.create({
    data: {
      userId: attempt.userId,
      scheduleId: attempt.scheduleId,
      title:
        exam.resultRelease === "IMMEDIATE"
          ? `Result Available: ${attempt.schedule.title}`
          : `Submission Recorded: ${attempt.schedule.title}`,
      message:
        exam.resultRelease === "IMMEDIATE"
          ? `Your scorecard is ready: ${result.obtainedMarks} / ${result.totalMarks} marks (${result.percentage}%).`
          : `Your attempt was submitted. Results will be released after the schedule window closes.`,
      type: NotificationType.RESULT_PUBLISHED,
      link: `/candidate/results/${attemptId}`,
    },
  });

  return {
    alreadySubmitted: false,
    status: isAuto ? AttemptStatus.AUTO_SUBMITTED : AttemptStatus.EVALUATED,
    result,
  };
}

export async function finalizeAttemptAndEvaluate(
  attemptId: string,
  targetStatus: "SUBMITTED" | "AUTO_SUBMITTED"
) {
  return prisma.$transaction((tx) =>
    finalizeAttemptInTx(tx, attemptId, targetStatus)
  );
}
