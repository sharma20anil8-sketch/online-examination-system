import { NextRequest, NextResponse } from "next/server";
import { Difficulty, Prisma, QuestionType, Role } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requireApiUser } from "@/lib/auth";
import { questionSchema } from "@/lib/validation";

export async function GET(request: NextRequest) {
  const { user, errorResponse } = await requireApiUser([Role.ADMIN, Role.EXAMINER]);
  if (errorResponse) return errorResponse;

  const { searchParams } = new URL(request.url);
  const search = searchParams.get("search")?.trim().slice(0, 100) ?? "";
  const categoryId = searchParams.get("categoryId")?.trim() ?? "";
  const subject = searchParams.get("subject")?.trim() ?? "";
  const topic = searchParams.get("topic")?.trim() ?? "";
  const difficulty = searchParams.get("difficulty")?.trim() ?? "";
  const type = searchParams.get("type")?.trim() ?? "";
  const includeArchived = searchParams.get("includeArchived") === "true";
  const allFlag = searchParams.get("all") === "true";
  const page = Math.max(1, Number(searchParams.get("page") ?? "1") || 1);
  const pageSize = 20;

  const where: Prisma.QuestionWhereInput = {
    ...(user.role === Role.EXAMINER ? { createdById: user.id } : {}),
    ...(includeArchived ? {} : { isArchived: false }),
    ...(categoryId ? { categoryId } : {}),
    ...(subject ? { category: { subject } } : {}),
    ...(topic ? { category: { topic } } : {}),
    ...(difficulty && ["EASY", "MEDIUM", "HARD"].includes(difficulty)
      ? { difficulty: difficulty as Difficulty }
      : {}),
    ...(type && ["MCQ", "TRUE_FALSE"].includes(type)
      ? { type: type as QuestionType }
      : {}),
    ...(search
      ? {
          OR: [
            { statement: { contains: search, mode: "insensitive" } },
            { category: { name: { contains: search, mode: "insensitive" } } },
            { category: { topic: { contains: search, mode: "insensitive" } } },
          ],
        }
      : {}),
  };

  const [totalCount, questions] = await Promise.all([
    prisma.question.count({ where }),
    prisma.question.findMany({
      where,
      include: {
        category: true,
        createdBy: { select: { id: true, name: true } },
        _count: { select: { examQuestions: true } },
      },
      orderBy: { createdAt: "desc" },
      ...(allFlag ? {} : { skip: (page - 1) * pageSize, take: pageSize }),
    }),
  ]);

  return NextResponse.json({
    questions,
    pagination: {
      page,
      pageSize,
      totalCount,
      totalPages: Math.max(1, Math.ceil(totalCount / pageSize)),
    },
  });
}

export async function POST(request: NextRequest) {
  const { user, errorResponse } = await requireApiUser([Role.ADMIN, Role.EXAMINER]);
  if (errorResponse) return errorResponse;

  try {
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

    const category = await prisma.questionCategory.findUnique({
      where: { id: parsed.data.categoryId },
    });
    if (!category) {
      return NextResponse.json(
        { error: "Selected category not found", fieldErrors: { categoryId: "Category not found" } },
        { status: 404 }
      );
    }

    const question = await prisma.question.create({
      data: {
        categoryId: parsed.data.categoryId,
        createdById: user.id,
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

    return NextResponse.json({ question }, { status: 201 });
  } catch (error) {
    console.error("Create question error:", error);
    return NextResponse.json({ error: "Failed to create question" }, { status: 500 });
  }
}
