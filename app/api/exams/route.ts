import { NextRequest, NextResponse } from "next/server";
import { ActivityEventType, ExamStatus, Prisma, Role } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requireApiUser } from "@/lib/auth";
import { logActivity } from "@/lib/audit";
import { validateExamForPublish } from "@/lib/evaluation";
import { examSchema } from "@/lib/validation";

interface StoredOption {
  id: string;
  text: string;
}

export async function GET() {
  const { user, errorResponse } = await requireApiUser([Role.ADMIN, Role.EXAMINER]);
  if (errorResponse) return errorResponse;

  const exams = await prisma.exam.findMany({
    where: user.role === Role.EXAMINER ? { createdById: user.id } : {},
    include: {
      createdBy: { select: { id: true, name: true } },
      examQuestions: {
        orderBy: { orderIndex: "asc" },
        include: {
          question: {
            include: { category: true },
          },
        },
      },
      schedules: {
        select: {
          id: true,
          status: true,
          startTime: true,
          endTime: true,
          _count: { select: { attempts: true, eligibleCandidates: true } },
        },
      },
      _count: { select: { schedules: true } },
    },
    orderBy: { createdAt: "desc" },
  });

  return NextResponse.json({ exams });
}

export async function POST(request: NextRequest) {
  const { user, errorResponse } = await requireApiUser([Role.ADMIN, Role.EXAMINER]);
  if (errorResponse) return errorResponse;

  try {
    const body = await request.json();
    const parsed = examSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid exam configuration" },
        { status: 400 }
      );
    }

    const questionIds = parsed.data.questions.map((q) => q.questionId);
    const dbQuestions =
      questionIds.length > 0
        ? await prisma.question.findMany({ where: { id: { in: questionIds } } })
        : [];
    const qMap = new Map(dbQuestions.map((q) => [q.id, q]));

    if (dbQuestions.length !== new Set(questionIds).size) {
      return NextResponse.json(
        { error: "One or more selected questions do not exist." },
        { status: 400 }
      );
    }

    const negEnabled = parsed.data.negativeMarkingMode !== "OFF" && parsed.data.negativeMarkingEnabled;
    const computedPassMarks =
      parsed.data.passMarks !== undefined && parsed.data.passMarks !== null
        ? parsed.data.passMarks
        : parsed.data.passingPercentage !== undefined &&
            parsed.data.passingPercentage !== null
          ? Math.round(
              ((parsed.data.passingPercentage / 100) * parsed.data.totalMarks +
                Number.EPSILON) *
                100
            ) / 100
          : null;

    if (parsed.data.status === ExamStatus.PUBLISHED) {
      const errors = validateExamForPublish({
        title: parsed.data.title,
        instructions: parsed.data.instructions,
        durationMinutes: parsed.data.durationMinutes,
        totalMarks: parsed.data.totalMarks,
        passMarks: computedPassMarks,
        passingPercentage: parsed.data.passingPercentage ?? null,
        questions: parsed.data.questions.map((item) => {
          const q = qMap.get(item.questionId)!;
          const options = (q.options as unknown as StoredOption[]) ?? [];
          return {
            questionId: q.id,
            marks: item.marksOverride ?? q.marks,
            negativeMarks: item.negativeMarksOverride ?? q.negativeMarks,
            optionIds: options.map((o) => o.id),
            correctOptionId: q.correctOptionId,
          };
        }),
      });
      if (errors.length > 0) {
        return NextResponse.json(
          { error: errors[0], validationErrors: errors },
          { status: 400 }
        );
      }
    }

    const exam = await prisma.exam.create({
      data: {
        createdById: user.id,
        title: parsed.data.title,
        description: parsed.data.description ?? null,
        subject: parsed.data.subject,
        instructions: parsed.data.instructions,
        durationMinutes: parsed.data.durationMinutes,
        totalMarks: parsed.data.totalMarks,
        passMarks: computedPassMarks,
        passingPercentage: parsed.data.passingPercentage ?? null,
        negativeMarkingEnabled: negEnabled,
        negativeMarkingMode: negEnabled ? parsed.data.negativeMarkingMode : "OFF",
        uniformNegativeMarks: parsed.data.uniformNegativeMarks,
        allowNegativeTotal: parsed.data.allowNegativeTotal,
        resultRelease: parsed.data.resultRelease,
        allowAnswerReview: parsed.data.allowAnswerReview,
        shuffleQuestions: parsed.data.shuffleQuestions,
        shuffleOptions: parsed.data.shuffleOptions,
        requireFullscreen: parsed.data.requireFullscreen,
        status: parsed.data.status,
        examQuestions: {
          create: parsed.data.questions.map((item, idx) => {
            const q = qMap.get(item.questionId)!;
            return {
              questionId: item.questionId,
              orderIndex: item.orderIndex ?? idx,
              marksOverride: item.marksOverride ?? q.marks,
              negativeMarksOverride: item.negativeMarksOverride ?? q.negativeMarks,
              statementSnapshot: q.statement,
              optionsSnapshot: q.options as Prisma.InputJsonValue,
              correctOptionSnapshot: q.correctOptionId,
            };
          }),
        },
      },
      include: {
        examQuestions: {
          orderBy: { orderIndex: "asc" },
          include: { question: { include: { category: true } } },
        },
      },
    });

    if (exam.status === ExamStatus.PUBLISHED) {
      await logActivity({
        userId: user.id,
        eventType: ActivityEventType.EXAM_PUBLISHED,
        details: { examId: exam.id, title: exam.title },
      });
    }

    return NextResponse.json({ exam }, { status: 201 });
  } catch (error) {
    console.error("Create exam error:", error);
    return NextResponse.json({ error: "Failed to create exam" }, { status: 500 });
  }
}
