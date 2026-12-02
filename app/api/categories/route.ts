import { NextRequest, NextResponse } from "next/server";
import { Role } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requireApiUser } from "@/lib/auth";
import { categorySchema } from "@/lib/validation";

export async function GET() {
  const { errorResponse } = await requireApiUser([Role.ADMIN, Role.EXAMINER]);
  if (errorResponse) return errorResponse;

  const categories = await prisma.questionCategory.findMany({
    orderBy: [{ subject: "asc" }, { topic: "asc" }],
    include: {
      _count: { select: { questions: true } },
    },
  });

  return NextResponse.json({ categories });
}

export async function POST(request: NextRequest) {
  const { errorResponse } = await requireApiUser([Role.ADMIN, Role.EXAMINER]);
  if (errorResponse) return errorResponse;

  try {
    const body = await request.json();
    const parsed = categorySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid category data" },
        { status: 400 }
      );
    }

    const existing = await prisma.questionCategory.findUnique({
      where: {
        subject_topic: {
          subject: parsed.data.subject,
          topic: parsed.data.topic,
        },
      },
    });

    if (existing) {
      return NextResponse.json(
        { error: "A category with this subject and topic already exists." },
        { status: 409 }
      );
    }

    const category = await prisma.questionCategory.create({
      data: {
        name: parsed.data.name,
        subject: parsed.data.subject,
        topic: parsed.data.topic,
        description: parsed.data.description ?? null,
      },
    });

    return NextResponse.json({ category }, { status: 201 });
  } catch (error) {
    console.error("Create category error:", error);
    return NextResponse.json({ error: "Failed to create category" }, { status: 500 });
  }
}
