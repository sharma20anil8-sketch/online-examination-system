import { NextRequest, NextResponse } from "next/server";
import { ActivityEventType, Role } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireApiUser } from "@/lib/auth";
import { getBooleanSetting, logActivity } from "@/lib/audit";

const settingsUpdateSchema = z.object({
  allowCandidateSelfRegistration: z.boolean(),
});

export async function GET() {
  const { errorResponse } = await requireApiUser([Role.ADMIN]);
  if (errorResponse) return errorResponse;

  const allowCandidateSelfRegistration = await getBooleanSetting(
    "allowCandidateSelfRegistration",
    true
  );

  return NextResponse.json({ allowCandidateSelfRegistration });
}

export async function PATCH(request: NextRequest) {
  const { user, errorResponse } = await requireApiUser([Role.ADMIN]);
  if (errorResponse) return errorResponse;

  try {
    const body = await request.json();
    const parsed = settingsUpdateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid settings payload" }, { status: 400 });
    }

    await prisma.systemSetting.upsert({
      where: { key: "allowCandidateSelfRegistration" },
      update: { value: String(parsed.data.allowCandidateSelfRegistration) },
      create: {
        key: "allowCandidateSelfRegistration",
        value: String(parsed.data.allowCandidateSelfRegistration),
      },
    });

    await logActivity({
      userId: user.id,
      eventType: ActivityEventType.POLICY_UPDATED,
      details: {
        allowCandidateSelfRegistration: parsed.data.allowCandidateSelfRegistration,
      },
    });

    return NextResponse.json({
      allowCandidateSelfRegistration: parsed.data.allowCandidateSelfRegistration,
    });
  } catch (error) {
    console.error("Settings update error:", error);
    return NextResponse.json({ error: "Failed to update settings" }, { status: 500 });
  }
}
