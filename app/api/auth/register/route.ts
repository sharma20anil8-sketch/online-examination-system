import { NextRequest, NextResponse } from "next/server";
import { ActivityEventType, Role } from "@prisma/client";
import { prisma } from "@/lib/db";
import { hashPassword, setSessionCookie } from "@/lib/auth";
import { getBooleanSetting, logActivity } from "@/lib/audit";
import { checkRateLimit } from "@/lib/rate-limit";
import { registerSchema } from "@/lib/validation";

export async function POST(request: NextRequest) {
  try {
    const ip = request.headers.get("x-forwarded-for") ?? "local";
    const rl = checkRateLimit(`register:${ip}`, 20, 60_000);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "Too many registration attempts. Please try again shortly." },
        { status: 429 }
      );
    }

    const selfRegAllowed = await getBooleanSetting("allowCandidateSelfRegistration", true);
    if (!selfRegAllowed) {
      return NextResponse.json(
        { error: "Candidate self-registration is currently disabled by administrator policy." },
        { status: 403 }
      );
    }

    const body = await request.json();
    const parsed = registerSchema.safeParse(body);
    if (!parsed.success) {
      const fieldErrors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? "form");
        if (!fieldErrors[key]) fieldErrors[key] = issue.message;
      }
      return NextResponse.json(
        {
          error: parsed.error.issues[0]?.message ?? "Invalid registration input",
          fieldErrors,
        },
        { status: 400 }
      );
    }

    const existing = await prisma.user.findUnique({
      where: { email: parsed.data.email },
      select: { id: true },
    });
    if (existing) {
      return NextResponse.json(
        {
          error: "Email already registered",
          fieldErrors: { email: "Email already registered" },
        },
        { status: 409 }
      );
    }

    const passwordHash = await hashPassword(parsed.data.password);
    const created = await prisma.user.create({
      data: {
        name: parsed.data.name,
        email: parsed.data.email,
        passwordHash,
        role: Role.CANDIDATE,
        isActive: true,
      },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        isActive: true,
      },
    });

    await logActivity({
      userId: created.id,
      eventType: ActivityEventType.USER_CREATED,
      details: { source: "self_registration", email: created.email },
    });

    await setSessionCookie(created);

    return NextResponse.json({ user: created }, { status: 201 });
  } catch (error) {
    console.error("Register error:", error);
    return NextResponse.json(
      { error: "Unable to complete registration" },
      { status: 500 }
    );
  }
}
