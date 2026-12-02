import { NextRequest, NextResponse } from "next/server";
import { ActivityEventType, AttemptStatus, Prisma, Role } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requireApiUser } from "@/lib/auth";

const FLAG_EVENT_TYPES: ActivityEventType[] = [
  ActivityEventType.TAB_SWITCH,
  ActivityEventType.PAGE_LEAVE,
  ActivityEventType.COPY_PASTE,
  ActivityEventType.RIGHT_CLICK,
  ActivityEventType.FULLSCREEN_EXIT,
  ActivityEventType.FULLSCREEN_BLOCKED,
];

function csvEscape(value: string | number | boolean | null | undefined): string {
  const s = value === null || value === undefined ? "" : String(value);
  if (s.includes(",") || s.includes('"') || s.includes("\n")) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export async function GET(request: NextRequest) {
  const { user, errorResponse } = await requireApiUser([Role.ADMIN, Role.EXAMINER]);
  if (errorResponse) return errorResponse;

  const { searchParams } = new URL(request.url);
  const examId = searchParams.get("examId")?.trim() ?? "";
  const subject = searchParams.get("subject")?.trim() ?? "";
  const from = searchParams.get("from")?.trim() ?? "";
  const to = searchParams.get("to")?.trim() ?? "";
  const format = searchParams.get("format")?.trim() ?? "";

  const examWhere: Prisma.ExamWhereInput = {
    ...(user.role === Role.EXAMINER ? { createdById: user.id } : {}),
    ...(examId ? { id: examId } : {}),
    ...(subject ? { subject: { contains: subject, mode: "insensitive" } } : {}),
  };

  const dateFilter: Prisma.DateTimeNullableFilter | undefined =
    from || to
      ? {
          ...(from && !Number.isNaN(Date.parse(from)) ? { gte: new Date(from) } : {}),
          ...(to && !Number.isNaN(Date.parse(to)) ? { lte: new Date(to) } : {}),
        }
      : undefined;

  const attemptWhere: Prisma.ExamAttemptWhereInput = {
    status: { not: AttemptStatus.IN_PROGRESS },
    ...(dateFilter ? { submittedAt: dateFilter } : {}),
    schedule: {
      exam: examWhere,
    },
  };

  const [exams, attempts, flaggedAttempts, questionCount, scheduleCount] =
    await Promise.all([
      prisma.exam.findMany({
        where: examWhere,
        include: {
          examQuestions: {
            include: {
              question: {
                select: { id: true, statement: true, correctOptionId: true },
              },
            },
          },
          schedules: {
            include: {
              _count: { select: { eligibleCandidates: true } },
              attempts: {
                where: {
                  status: { not: AttemptStatus.IN_PROGRESS },
                  ...(dateFilter ? { submittedAt: dateFilter } : {}),
                },
                include: {
                  user: { select: { id: true, name: true, email: true } },
                  result: true,
                  responses: true,
                  activityLogs: {
                    where: { eventType: { in: FLAG_EVENT_TYPES } },
                    select: { id: true, eventType: true, createdAt: true },
                  },
                },
              },
            },
          },
        },
        orderBy: { createdAt: "desc" },
      }),
      prisma.examAttempt.findMany({
        where: attemptWhere,
        include: {
          user: { select: { id: true, name: true, email: true } },
          schedule: {
            select: {
              id: true,
              title: true,
              exam: { select: { id: true, title: true, subject: true } },
            },
          },
          result: true,
          _count: {
            select: {
              activityLogs: {
                where: { eventType: { in: FLAG_EVENT_TYPES } },
              },
            },
          },
        },
        orderBy: { submittedAt: "desc" },
        take: 250,
      }),
      prisma.examAttempt.findMany({
        where: {
          isFlagged: true,
          schedule: { exam: examWhere },
        },
        include: {
          user: { select: { id: true, name: true, email: true } },
          schedule: {
            select: {
              id: true,
              title: true,
              exam: { select: { id: true, title: true } },
            },
          },
          result: { select: { obtainedMarks: true, totalMarks: true } },
          activityLogs: {
            where: { eventType: { in: FLAG_EVENT_TYPES } },
            orderBy: { createdAt: "desc" },
            select: {
              id: true,
              eventType: true,
              clientTime: true,
              createdAt: true,
            },
          },
        },
        orderBy: { updatedAt: "desc" },
        take: 100,
      }),
      prisma.question.count({
        where: {
          isArchived: false,
          ...(user.role === Role.EXAMINER ? { createdById: user.id } : {}),
        },
      }),
      prisma.examSchedule.count({
        where:
          user.role === Role.EXAMINER
            ? { OR: [{ createdById: user.id }, { exam: { createdById: user.id } }] }
            : {},
      }),
    ]);

  // FR-DB-06: CSV export of candidate results
  if (format === "csv") {
    const header = [
      "Candidate Name",
      "Candidate Email",
      "Exam Title",
      "Subject",
      "Schedule",
      "Attempt #",
      "Status",
      "Obtained Marks",
      "Total Marks",
      "Percentage",
      "Passed",
      "Flags",
      "Submitted At",
    ].join(",");

    const rows = attempts.map((a) =>
      [
        csvEscape(a.user.name),
        csvEscape(a.user.email),
        csvEscape(a.schedule.exam.title),
        csvEscape(a.schedule.exam.subject),
        csvEscape(a.schedule.title),
        csvEscape(a.attemptNumber),
        csvEscape(a.isAutoSubmitted ? "AUTO_SUBMITTED" : a.status),
        csvEscape(a.result?.obtainedMarks ?? ""),
        csvEscape(a.result?.totalMarks ?? ""),
        csvEscape(a.result ? `${a.result.percentage}%` : ""),
        csvEscape(
          a.result?.passed === null || a.result?.passed === undefined
            ? "N/A"
            : a.result.passed
              ? "Pass"
              : "Fail"
        ),
        csvEscape(a._count.activityLogs),
        csvEscape(a.submittedAt?.toISOString() ?? ""),
      ].join(",")
    );

    const csv = [header, ...rows].join("\n");
    return new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="oes-results-report.csv"',
      },
    });
  }

  const examSummaries = exams.map((exam) => {
    const evaluatedAttempts = exam.schedules.flatMap((s) =>
      s.attempts.filter((a) => a.result !== null)
    );
    const eligibleTotal = exam.schedules.reduce(
      (acc, s) => acc + s._count.eligibleCandidates,
      0
    );
    const scores = evaluatedAttempts.map((a) => a.result!.obtainedMarks);
    const avgScore =
      scores.length > 0
        ? Math.round((scores.reduce((sum, v) => sum + v, 0) / scores.length) * 100) /
          100
        : 0;
    const highestScore = scores.length > 0 ? Math.max(...scores) : 0;
    const lowestScore = scores.length > 0 ? Math.min(...scores) : 0;
    const passCount = evaluatedAttempts.filter((a) => a.result?.passed === true).length;
    const passEligibleCount = evaluatedAttempts.filter(
      (a) => a.result?.passed !== null
    ).length;
    const passPercentage =
      passEligibleCount > 0
        ? Math.round((passCount / passEligibleCount) * 1000) / 10
        : null;

    const questionAnalysis = exam.examQuestions.map((eq) => {
      let correct = 0;
      let incorrect = 0;
      let unanswered = 0;
      const correctOpt = eq.correctOptionSnapshot ?? eq.question.correctOptionId;
      for (const att of evaluatedAttempts) {
        const resp = att.responses.find((r) => r.questionId === eq.questionId);
        if (!resp || !resp.selectedOptionId) {
          unanswered += 1;
        } else if (resp.selectedOptionId === correctOpt) {
          correct += 1;
        } else {
          incorrect += 1;
        }
      }
      const total = correct + incorrect + unanswered;
      return {
        questionId: eq.questionId,
        statement: eq.statementSnapshot ?? eq.question.statement,
        correct,
        incorrect,
        unanswered,
        accuracyPct: total > 0 ? Math.round((correct / total) * 1000) / 10 : 0,
      };
    });

    return {
      examId: exam.id,
      title: exam.title,
      subject: exam.subject,
      totalMarks: exam.totalMarks,
      eligibleCount: eligibleTotal,
      attemptCount: evaluatedAttempts.length,
      avgScore,
      highestScore,
      lowestScore,
      passPercentage,
      questionAnalysis,
    };
  });

  const totalFlaggedEvents = flaggedAttempts.reduce(
    (sum, a) => sum + a.activityLogs.length,
    0
  );

  return NextResponse.json({
    overview: {
      totalQuestions: questionCount,
      totalExams: exams.length,
      totalSchedules: scheduleCount,
      totalEvaluatedAttempts: attempts.filter((a) => a.result !== null).length,
      totalFlaggedEvents,
      flaggedAttemptsCount: flaggedAttempts.length,
    },
    examSummaries,
    candidateResults: attempts.map((a) => ({
      attemptId: a.id,
      attemptNumber: a.attemptNumber,
      status: a.isAutoSubmitted ? "AUTO_SUBMITTED" : a.status,
      submittedAt: a.submittedAt,
      candidate: a.user,
      examTitle: a.schedule.exam.title,
      subject: a.schedule.exam.subject,
      scheduleTitle: a.schedule.title,
      result: a.result,
      flagCount: a._count.activityLogs,
    })),
    flaggedAttempts: flaggedAttempts.map((fa) => ({
      attemptId: fa.id,
      flagStatus: fa.flagStatus,
      flagReviewNote: fa.flagReviewNote,
      candidate: fa.user,
      examTitle: fa.schedule.exam.title,
      scheduleTitle: fa.schedule.title,
      result: fa.result,
      events: fa.activityLogs,
    })),
  });
}
