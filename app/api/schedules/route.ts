import { NextRequest, NextResponse } from "next/server";
import {
  ActivityEventType,
  ExamStatus,
  NotificationType,
  Role,
  ScheduleStatus,
} from "@prisma/client";
import { prisma } from "@/lib/db";
import { requireApiUser } from "@/lib/auth";
import { logActivity } from "@/lib/audit";
import {
  parseCandidateEmailsCsv,
  syncUpcomingRemindersForUser,
} from "@/lib/reminders";
import { scheduleSchema } from "@/lib/validation";

export async function GET() {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  if (user.role === Role.CANDIDATE) {
    await syncUpcomingRemindersForUser(user.id).catch(() => undefined);

    const schedules = await prisma.examSchedule.findMany({
      where: {
        status: { not: ScheduleStatus.CANCELLED },
        eligibleCandidates: {
          some: { userId: user.id },
        },
      },
      orderBy: { startTime: "asc" },
      select: {
        id: true,
        title: true,
        startTime: true,
        endTime: true,
        status: true,
        exam: {
          select: {
            id: true,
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
            requireFullscreen: true,
            _count: { select: { examQuestions: true } },
          },
        },
        eligibleCandidates: {
          where: { userId: user.id },
          select: { maxAttempts: true },
        },
        attempts: {
          where: { userId: user.id },
          orderBy: { attemptNumber: "desc" },
          select: {
            id: true,
            attemptNumber: true,
            status: true,
            isAutoSubmitted: true,
            startedAt: true,
            expiresAt: true,
            submittedAt: true,
            result: {
              select: {
                id: true,
                totalMarks: true,
                obtainedMarks: true,
                percentage: true,
                correctCount: true,
                incorrectCount: true,
                unansweredCount: true,
                passed: true,
                evaluatedAt: true,
              },
            },
          },
        },
      },
    });

    // BR-13: Hide results until schedule endTime when resultRelease === AFTER_SCHEDULE_END
    const now = new Date();
    const sanitized = schedules.map((s) => ({
      ...s,
      attempts: s.attempts.map((a) => {
        const resultReleased =
          s.exam.resultRelease === "IMMEDIATE" || now >= s.endTime;
        return {
          ...a,
          resultReleased,
          result: resultReleased ? a.result : null,
        };
      }),
    }));

    return NextResponse.json({ schedules: sanitized });
  }

  const schedules = await prisma.examSchedule.findMany({
    where:
      user.role === Role.EXAMINER
        ? { OR: [{ createdById: user.id }, { exam: { createdById: user.id } }] }
        : {},
    orderBy: { startTime: "desc" },
    include: {
      exam: {
        select: {
          id: true,
          title: true,
          subject: true,
          durationMinutes: true,
          totalMarks: true,
          status: true,
          _count: { select: { examQuestions: true } },
        },
      },
      eligibleCandidates: {
        include: {
          user: { select: { id: true, name: true, email: true, isActive: true } },
        },
      },
      attempts: {
        select: {
          id: true,
          userId: true,
          attemptNumber: true,
          status: true,
          isFlagged: true,
          submittedAt: true,
          result: { select: { obtainedMarks: true, totalMarks: true, passed: true } },
        },
      },
    },
  });

  return NextResponse.json({ schedules });
}

export async function POST(request: NextRequest) {
  const { user, errorResponse } = await requireApiUser([Role.ADMIN, Role.EXAMINER]);
  if (errorResponse) return errorResponse;

  try {
    const body = await request.json();
    const parsed = scheduleSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid schedule payload" },
        { status: 400 }
      );
    }

    const exam = await prisma.exam.findUnique({
      where: { id: parsed.data.examId },
      include: { _count: { select: { examQuestions: true } } },
    });

    if (!exam) {
      return NextResponse.json({ error: "Exam not found" }, { status: 404 });
    }
    if (user.role === Role.EXAMINER && exam.createdById !== user.id) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    if (exam.status !== ExamStatus.PUBLISHED || exam._count.examQuestions === 0) {
      return NextResponse.json(
        { error: "Only published exams with at least one question can be scheduled." },
        { status: 400 }
      );
    }

    const startTime = new Date(parsed.data.startTime);
    const endTime = new Date(parsed.data.endTime);
    const now = new Date();

    // FR-SC-01: Start must be in the future; end > start + exam duration
    if (startTime.getTime() <= now.getTime()) {
      return NextResponse.json(
        { error: "Schedule start time must be in the future." },
        { status: 400 }
      );
    }

    const minEndTimeMs = startTime.getTime() + exam.durationMinutes * 60 * 1000;
    if (endTime.getTime() <= minEndTimeMs) {
      return NextResponse.json(
        {
          error: `End time must be later than start time plus the exam duration (${exam.durationMinutes} mins).`,
        },
        { status: 400 }
      );
    }

    const candidateIdSet = new Set<string>(parsed.data.candidateIds);
    let unknownEmails: string[] = [];

    // FR-SC-02: Optional CSV upload of candidate emails
    if (parsed.data.candidateEmailsCsv?.trim()) {
      const csvParsed = parseCandidateEmailsCsv(parsed.data.candidateEmailsCsv);
      if (csvParsed.error) {
        return NextResponse.json({ error: csvParsed.error }, { status: 400 });
      }

      if (csvParsed.emails.length > 0) {
        const matched = await prisma.user.findMany({
          where: {
            email: { in: csvParsed.emails },
            role: Role.CANDIDATE,
            isActive: true,
          },
          select: { id: true, email: true },
        });
        const matchedEmails = new Set(matched.map((u) => u.email.toLowerCase()));
        for (const u of matched) candidateIdSet.add(u.id);
        unknownEmails = csvParsed.emails.filter((em) => !matchedEmails.has(em));
      }
    }

    const uniqueCandidateIds = Array.from(candidateIdSet);
    if (uniqueCandidateIds.length === 0) {
      return NextResponse.json(
        {
          error:
            "Select or upload at least one valid active candidate to schedule this exam.",
          unknownEmails,
        },
        { status: 400 }
      );
    }

    const validCandidates = await prisma.user.findMany({
      where: {
        id: { in: uniqueCandidateIds },
        role: Role.CANDIDATE,
        isActive: true,
      },
      select: { id: true },
    });

    if (validCandidates.length !== uniqueCandidateIds.length) {
      return NextResponse.json(
        { error: "One or more selected candidates are invalid or inactive." },
        { status: 400 }
      );
    }

    const schedule = await prisma.examSchedule.create({
      data: {
        examId: exam.id,
        createdById: user.id,
        title: parsed.data.title,
        startTime,
        endTime,
        status: parsed.data.status ?? ScheduleStatus.SCHEDULED,
        eligibleCandidates: {
          create: uniqueCandidateIds.map((userId) => ({
            userId,
            maxAttempts: 1,
          })),
        },
      },
      include: {
        exam: { select: { id: true, title: true } },
        eligibleCandidates: {
          include: { user: { select: { id: true, name: true, email: true } } },
        },
      },
    });

    await Promise.all([
      logActivity({
        userId: user.id,
        eventType: ActivityEventType.SCHEDULE_CREATED,
        details: {
          scheduleId: schedule.id,
          examId: exam.id,
          candidateCount: uniqueCandidateIds.length,
        },
      }),
      prisma.notification.createMany({
        data: uniqueCandidateIds.map((userId) => ({
          userId,
          scheduleId: schedule.id,
          title: `Exam Scheduled: ${schedule.title}`,
          message: `${exam.title} is scheduled from ${startTime.toLocaleString()} to ${endTime.toLocaleString()}.`,
          type: NotificationType.EXAM_SCHEDULED,
          link: `/exam/${schedule.id}`,
        })),
      }),
    ]);

    return NextResponse.json({ schedule, unknownEmails }, { status: 201 });
  } catch (error) {
    console.error("Create schedule error:", error);
    return NextResponse.json({ error: "Failed to create schedule" }, { status: 500 });
  }
}
