import { NextRequest, NextResponse } from "next/server";
import { Prisma, Role } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requireApiUser } from "@/lib/auth";
import { questionSchema } from "@/lib/validation";

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireApiUser([Role.ADMIN, Role.EXAMINER]);
  if (errorResponse) return errorResponse;

  const { id } = await context.params;
  try {
    const existing = await prisma.question.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: "Question not found" }, { status: 404 });
    }
    if (user.role === Role.EXAMINER && existing.createdById !== user.id) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const body = await request.json();
    const parsed = questionSchema.safeParse(body);
    if (!parsed.success) {
      const fieldErrors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? "form");
        if (!fieldErrors[key]) fieldErrors[key] = issue.message;
      }
      return NextResponse.json(
        {
          error: parsed.error.issues[0]?.message ?? "Invalid question payload",
          fieldErrors,
        },
        { status: 400 }
      );
    }

    const updated = await prisma.$transaction(async (tx) => {
      const q = await tx.question.update({
        where: { id },
        data: {
          categoryId: parsed.data.categoryId,
          statement: parsed.data.statement,
          type: parsed.data.type,
          options: parsed.data.options as Prisma.InputJsonValue,
          correctOptionId: parsed.data.correctOptionId,
          difficulty: parsed.data.difficulty,
          marks: parsed.data.marks,
          negativeMarks: parsed.data.negativeMarks,
          isArchived: parsed.data.isArchived,
        },
        include: { category: true },
      });

      // FR-QB-08: Update snapshots only on exams that have NO attempts yet
      const linkedExams = await tx.examQuestion.findMany({
        where: { questionId: id },
        select: {
          id: true,
          exam: {
            select: {
              id: true,
              schedules: { select: { _count: { select: { attempts: true } } } },
            },
          },
        },
      });

      const unattemptedEqIds = linkedExams
        .filter((eq) =>
          eq.exam.schedules.every((s) => s._count.attempts === 0)
        )
        .map((eq) => eq.id);

      if (unattemptedEqIds.length > 0) {
        await tx.examQuestion.updateMany({
          where: { id: { in: unattemptedEqIds } },
          data: {
            statementSnapshot: parsed.data.statement,
            optionsSnapshot: parsed.data.options as Prisma.InputJsonValue,
            correctOptionSnapshot: parsed.data.correctOptionId,
          },
        });
      }

      return q;
    });

    return NextResponse.json({ question: updated });
  } catch (error) {
    console.error("Update question error:", error);
    return NextResponse.json({ error: "Failed to update question" }, { status: 500 });
  }
}

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireApiUser([Role.ADMIN, Role.EXAMINER]);
  if (errorResponse) return errorResponse;

  const { id } = await context.params;
  try {
    const existing = await prisma.question.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: "Question not found" }, { status: 404 });
    }
    if (user.role === Role.EXAMINER && existing.createdById !== user.id) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const usageCount = await prisma.examQuestion.count({ where: { questionId: id } });
    if (usageCount > 0) {
      const archived = await prisma.question.update({
        where: { id },
        data: { isArchived: true },
      });
      return NextResponse.json({
        archived: true,
        question: archived,
        message: "Question is linked to existing exams and has been archived instead of deleted.",
      });
    }

    await prisma.question.delete({ where: { id } });
    return NextResponse.json({ deleted: true });
  } catch (error) {
    console.error("Delete question error:", error);
    return NextResponse.json({ error: "Failed to delete question" }, { status: 500 });
  }
}
