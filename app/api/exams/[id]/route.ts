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

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireApiUser([Role.ADMIN, Role.EXAMINER]);
  if (errorResponse) return errorResponse;

  const { id } = await context.params;
  const exam = await prisma.exam.findUnique({
    where: { id },
    include: {
      examQuestions: {
        orderBy: { orderIndex: "asc" },
        include: { question: { include: { category: true } } },
      },
      schedules: { orderBy: { startTime: "desc" } },
    },
  });

  if (!exam) {
    return NextResponse.json({ error: "Exam not found" }, { status: 404 });
  }
  if (user.role === Role.EXAMINER && exam.createdById !== user.id) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  return NextResponse.json({ exam });
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireApiUser([Role.ADMIN, Role.EXAMINER]);
  if (errorResponse) return errorResponse;

  const { id } = await context.params;
  try {
    const existing = await prisma.exam.findUnique({
      where: { id },
      include: {
        schedules: { select: { _count: { select: { attempts: true } } } },
      },
    });
    if (!existing) {
      return NextResponse.json({ error: "Exam not found" }, { status: 404 });
    }
    if (user.role === Role.EXAMINER && existing.createdById !== user.id) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    // BR-05: Published exam's questions, marks, and negative marking rules cannot be edited once attempts exist
    const hasAttempts = existing.schedules.some((s) => s._count.attempts > 0);
    if (existing.status === ExamStatus.PUBLISHED && hasAttempts) {
      return NextResponse.json(
        {
          error:
            "This published exam already has candidate attempts; questions, marks, and negative marking rules are locked (BR-05).",
        },
        { status: 409 }
      );
    }

    const body = await request.json();
    const parsed = examSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid exam payload" },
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

    const negEnabled =
      parsed.data.negativeMarkingMode !== "OFF" && parsed.data.negativeMarkingEnabled;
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

    const exam = await prisma.$transaction(async (tx) => {
      await tx.examQuestion.deleteMany({ where: { examId: id } });
      return tx.exam.update({
        where: { id },
        data: {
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
    });

    if (
      existing.status !== ExamStatus.PUBLISHED &&
      exam.status === ExamStatus.PUBLISHED
    ) {
      await logActivity({
        userId: user.id,
        eventType: ActivityEventType.EXAM_PUBLISHED,
        details: { examId: exam.id, title: exam.title },
      });
    }

    return NextResponse.json({ exam });
  } catch (error) {
    console.error("Update exam error:", error);
    return NextResponse.json({ error: "Failed to update exam" }, { status: 500 });
  }
}

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireApiUser([Role.ADMIN, Role.EXAMINER]);
  if (errorResponse) return errorResponse;

  const { id } = await context.params;
  const existing = await prisma.exam.findUnique({ where: { id } });
  if (!existing) {
    return NextResponse.json({ error: "Exam not found" }, { status: 404 });
  }
  if (user.role === Role.EXAMINER && existing.createdById !== user.id) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const scheduleCount = await prisma.examSchedule.count({ where: { examId: id } });
  if (scheduleCount > 0) {
    return NextResponse.json(
      { error: "Cannot delete an exam that has existing schedules." },
      { status: 409 }
    );
  }

  await prisma.exam.delete({ where: { id } });
  return NextResponse.json({ deleted: true });
}
