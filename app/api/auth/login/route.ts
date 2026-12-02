import { NextRequest, NextResponse } from "next/server";
import { ActivityEventType } from "@prisma/client";
import { prisma } from "@/lib/db";
import { setSessionCookie, verifyPassword } from "@/lib/auth";
import { logActivity } from "@/lib/audit";
import { checkRateLimit } from "@/lib/rate-limit";
import { loginSchema } from "@/lib/validation";

const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MINUTES = 15;

export async function POST(request: NextRequest) {
  try {
    const ip = request.headers.get("x-forwarded-for") ?? "local";
    const body = await request.json();
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid credentials payload" },
        { status: 400 }
      );
    }

    // Rate limit per (ip, email) so campus NAT / 100-candidate labs can log in concurrently (SEC-08)
    const rlAccount = checkRateLimit(`login:${ip}:${parsed.data.email}`, 20, 60_000);
    const rlIp = checkRateLimit(`login:${ip}`, 500, 60_000);
    if (!rlAccount.allowed || !rlIp.allowed) {
      return NextResponse.json(
        { error: "Too many login requests. Please wait a moment and try again." },
        { status: 429 }
      );
    }

    const user = await prisma.user.findUnique({
      where: { email: parsed.data.email },
    });

    const now = new Date();

    if (!user) {
      return NextResponse.json(
        { error: "Invalid email or password" },
        { status: 401 }
      );
    }

    if (user.lockedUntil && user.lockedUntil > now) {
      return NextResponse.json(
        {
          error:
            "Account temporarily locked due to multiple failed login attempts. Try again in 15 minutes.",
        },
        { status: 429 }
      );
    }

    const valid = await verifyPassword(parsed.data.password, user.passwordHash);
    if (!valid) {
      const nextCount =
        user.lockedUntil && user.lockedUntil <= now ? 1 : user.failedLoginCount + 1;
      const shouldLock = nextCount >= MAX_FAILED_ATTEMPTS;

      await prisma.user.update({
        where: { id: user.id },
        data: {
          failedLoginCount: nextCount,
          lockedUntil: shouldLock
            ? new Date(now.getTime() + LOCKOUT_MINUTES * 60 * 1000)
            : null,
        },
      });

      await logActivity({
        userId: user.id,
        eventType: ActivityEventType.LOGIN_FAILED,
        details: { failedCount: nextCount, locked: shouldLock },
      });

      if (shouldLock) {
        return NextResponse.json(
          {
            error:
              "Account temporarily locked due to multiple failed login attempts. Try again in 15 minutes.",
          },
          { status: 429 }
        );
      }

      return NextResponse.json(
        { error: "Invalid email or password" },
        { status: 401 }
      );
    }

    if (!user.isActive) {
      return NextResponse.json(
        { error: "Invalid email or password" },
        { status: 401 }
      );
    }

    await prisma.user.update({
      where: { id: user.id },
      data: { failedLoginCount: 0, lockedUntil: null },
    });

    const authUser = {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      isActive: user.isActive,
    };

    const sessionId = await setSessionCookie(authUser);

    await logActivity({
      userId: user.id,
      eventType: ActivityEventType.LOGIN_SUCCESS,
      details: { role: user.role, sessionId },
    });

    return NextResponse.json({ user: authUser });
  } catch (error) {
    console.error("Login error:", error);
    return NextResponse.json(
      { error: "Unable to process login request" },
      { status: 500 }
    );
  }
}
