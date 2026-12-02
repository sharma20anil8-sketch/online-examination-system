import { NextResponse } from "next/server";
import { ActivityEventType } from "@prisma/client";
import { clearSessionCookie } from "@/lib/auth";
import { logActivity } from "@/lib/audit";

export async function POST() {
  const userId = await clearSessionCookie();
  if (userId) {
    await logActivity({
      userId,
      eventType: ActivityEventType.LOGOUT,
      details: {},
    }).catch(() => undefined);
  }
  return NextResponse.json({ ok: true });
}
