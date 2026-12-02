import { NextRequest, NextResponse } from "next/server";
import { ActivityEventType, ExamStatus, Role } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requireApiUser } from "@/lib/auth";
import { logActivity } from "@/lib/audit";
import { validateExamForPublish } from "@/lib/evaluation";

interface StoredOption {
  id: string;
  text: string;
}

export async function POST(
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
        include: { question: true },
      },
    },
  });

  if (!exam) {
    return NextResponse.json({ error: "Exam not found" }, { status: 404 });
  }
  if (user.role === Role.EXAMINER && exam.createdById !== user.id) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const errors = validateExamForPublish({
    title: exam.title,
    instructions: exam.instructions,
    durationMinutes: exam.durationMinutes,
    totalMarks: exam.totalMarks,
    passMarks: exam.passMarks,
    passingPercentage: exam.passingPercentage,
    questions: exam.examQuestions.map((eq) => {
      const options = (eq.question.options as unknown as StoredOption[]) ?? [];
      return {
        questionId: eq.questionId,
        marks: eq.marksOverride ?? eq.question.marks,
        negativeMarks: eq.negativeMarksOverride ?? eq.question.negativeMarks,
        optionIds: options.map((o) => o.id),
        correctOptionId: eq.question.correctOptionId,
      };
    }),
  });

  if (errors.length > 0) {
    return NextResponse.json(
      { error: errors[0], validationErrors: errors },
      { status: 400 }
    );
  }

  const updated = await prisma.exam.update({
    where: { id },
    data: { status: ExamStatus.PUBLISHED },
  });

  await logActivity({
    userId: user.id,
    eventType: ActivityEventType.EXAM_PUBLISHED,
    details: { examId: updated.id, title: updated.title },
  });

  return NextResponse.json({ exam: updated });
}
