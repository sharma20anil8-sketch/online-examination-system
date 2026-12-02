import { NextRequest, NextResponse } from "next/server";
import { Role } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireApiUser } from "@/lib/auth";
import { startOrResumeAttemptInTx } from "@/lib/attempt-service";

const startSchema = z.object({
  scheduleId: z.string().trim().min(1),
});

export async function POST(request: NextRequest) {
  const { user, errorResponse } = await requireApiUser([Role.CANDIDATE]);
  if (errorResponse) return errorResponse;

  try {
    const body = await request.json();
    const parsed = startSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "scheduleId is required" }, { status: 400 });
    }

    const outcome = await prisma.$transaction((tx) =>
      startOrResumeAttemptInTx(tx, {
        scheduleId: parsed.data.scheduleId,
        userId: user.id,
        sessionId: user.sessionId,
      })
    );

    if ("error" in outcome) {
      return NextResponse.json({ error: outcome.error }, { status: outcome.status });
    }

    return NextResponse.json(
      { attemptId: outcome.attempt.id, resumed: outcome.resumed },
      { status: outcome.status }
    );
  } catch (error) {
    console.error("Start attempt error:", error);
    return NextResponse.json({ error: "Failed to start exam attempt" }, { status: 500 });
  }
}
