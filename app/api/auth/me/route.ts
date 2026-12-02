import { connection, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { getBooleanSetting } from "@/lib/audit";

export async function GET() {
  await connection();
  const [user, allowCandidateSelfRegistration] = await Promise.all([
    getCurrentUser(),
    getBooleanSetting("allowCandidateSelfRegistration", true),
  ]);
  return NextResponse.json({ user, allowCandidateSelfRegistration });
}
