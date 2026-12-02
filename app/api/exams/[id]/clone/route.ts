import { NextRequest, NextResponse } from "next/server";
import { ActivityEventType, ExamStatus, Prisma, Role } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requireApiUser } from "@/lib/auth";
import { logActivity } from "@/lib/audit";

export async function POST(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireApiUser([Role.ADMIN, Role.EXAMINER]);
  if (errorResponse) return errorResponse;

  const { id } = await context.params;
  const source = await prisma.exam.findUnique({
    where: { id },
    include: {
      examQuestions: {
        orderBy: { orderIndex: "asc" },
        include: { question: true },
      },
    },
  });

  if (!source) {
    return NextResponse.json({ error: "Exam not found" }, { status: 404 });
  }
  if (user.role === Role.EXAMINER && source.createdById !== user.id) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const cloned = await prisma.exam.create({
    data: {
      createdById: user.id,
      title: `${source.title.slice(0, 140)} (Copy)`,
      description: source.description,
      subject: source.subject,
      instructions: source.instructions,
      durationMinutes: source.durationMinutes,
      totalMarks: source.totalMarks,
      passMarks: source.passMarks,
      passingPercentage: source.passingPercentage,
      negativeMarkingEnabled: source.negativeMarkingEnabled,
      negativeMarkingMode: source.negativeMarkingMode,
      uniformNegativeMarks: source.uniformNegativeMarks,
      allowNegativeTotal: source.allowNegativeTotal,
      resultRelease: source.resultRelease,
      allowAnswerReview: source.allowAnswerReview,
      shuffleQuestions: source.shuffleQuestions,
      shuffleOptions: source.shuffleOptions,
      requireFullscreen: source.requireFullscreen,
      status: ExamStatus.DRAFT,
      examQuestions: {
        create: source.examQuestions.map((eq, idx) => ({
          questionId: eq.questionId,
          orderIndex: idx,
          marksOverride: eq.marksOverride ?? eq.question.marks,
          negativeMarksOverride: eq.negativeMarksOverride ?? eq.question.negativeMarks,
          statementSnapshot: eq.statementSnapshot ?? eq.question.statement,
          optionsSnapshot: (eq.optionsSnapshot ??
            eq.question.options) as Prisma.InputJsonValue,
          correctOptionSnapshot:
            eq.correctOptionSnapshot ?? eq.question.correctOptionId,
        })),
      },
    },
    include: {
      examQuestions: {
        orderBy: { orderIndex: "asc" },
        include: { question: { include: { category: true } } },
      },
    },
  });

  await logActivity({
    userId: user.id,
    eventType: ActivityEventType.EXAM_CLONED,
    details: { sourceExamId: source.id, clonedExamId: cloned.id },
  });

  return NextResponse.json({ exam: cloned }, { status: 201 });
}
