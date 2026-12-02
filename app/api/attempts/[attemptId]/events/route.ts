import { NextRequest, NextResponse } from "next/server";
import { AttemptStatus, Prisma, Role } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requireApiUser } from "@/lib/auth";
import { malpracticeEventSchema } from "@/lib/validation";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ attemptId: string }> }
) {
  const { user, errorResponse } = await requireApiUser([Role.CANDIDATE]);
  if (errorResponse) return errorResponse;

  const { attemptId } = await context.params;
  try {
    const body = await request.json();
    const parsed = malpracticeEventSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid event type" }, { status: 400 });
    }

    const attempt = await prisma.examAttempt.findUnique({
      where: { id: attemptId },
      select: { id: true, userId: true, status: true, isFlagged: true },
    });

    if (!attempt || attempt.userId !== user.id) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    if (attempt.status !== AttemptStatus.IN_PROGRESS) {
      return NextResponse.json({ logged: false });
    }

    const clientTime = parsed.data.clientTime
      ? new Date(parsed.data.clientTime)
      : null;

    await prisma.$transaction(async (tx) => {
      await tx.activityLog.create({
        data: {
          attemptId: attempt.id,
          userId: user.id,
          eventType: parsed.data.eventType,
          clientTime,
          details: (parsed.data.details ?? {}) as Prisma.InputJsonValue,
        },
      });
      if (!attempt.isFlagged) {
        await tx.examAttempt.update({
          where: { id: attempt.id },
          data: { isFlagged: true },
        });
      }
    });

    return NextResponse.json({ logged: true }, { status: 201 });
  } catch (error) {
    console.error("Log malpractice event error:", error);
    return NextResponse.json({ error: "Failed to log event" }, { status: 500 });
  }
}
