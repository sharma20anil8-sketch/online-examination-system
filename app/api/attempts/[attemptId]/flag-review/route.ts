import { NextRequest, NextResponse } from "next/server";
import { ActivityEventType, Role } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requireApiUser } from "@/lib/auth";
import { logActivity } from "@/lib/audit";
import { flagReviewSchema } from "@/lib/validation";

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ attemptId: string }> }
) {
  const { user, errorResponse } = await requireApiUser([Role.ADMIN, Role.EXAMINER]);
  if (errorResponse) return errorResponse;

  const { attemptId } = await context.params;
  try {
    const body = await request.json();
    const parsed = flagReviewSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid review payload" },
        { status: 400 }
      );
    }

    const attempt = await prisma.examAttempt.findUnique({
      where: { id: attemptId },
      include: {
        schedule: { include: { exam: { select: { createdById: true } } } },
      },
    });

    if (!attempt) {
      return NextResponse.json({ error: "Attempt not found" }, { status: 404 });
    }

    if (
      user.role === Role.EXAMINER &&
      attempt.schedule.exam.createdById !== user.id
    ) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const updated = await prisma.examAttempt.update({
      where: { id: attemptId },
      data: {
        flagStatus: parsed.data.flagStatus,
        flagReviewNote: parsed.data.flagReviewNote ?? null,
      },
      select: {
        id: true,
        isFlagged: true,
        flagStatus: true,
        flagReviewNote: true,
      },
    });

    await logActivity({
      attemptId,
      userId: user.id,
      eventType: ActivityEventType.FLAG_REVIEWED,
      details: {
        flagStatus: parsed.data.flagStatus,
        hasNote: Boolean(parsed.data.flagReviewNote),
      },
    });

    return NextResponse.json({ attempt: updated });
  } catch (error) {
    console.error("Flag review error:", error);
    return NextResponse.json({ error: "Failed to save flag review" }, { status: 500 });
  }
}
