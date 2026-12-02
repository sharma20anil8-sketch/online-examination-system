import bcrypt from "bcryptjs";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { NextResponse } from "next/server";
import { AttemptStatus, Role } from "@prisma/client";
import { prisma } from "@/lib/db";
import {
  SESSION_COOKIE_NAME,
  SESSION_INACTIVITY_MS,
  SESSION_MAX_AGE_SECONDS,
  signSessionToken,
  verifySessionToken,
  type SessionPayload,
} from "@/lib/session";

export { SESSION_COOKIE_NAME, type SessionPayload };

export interface AuthenticatedUser {
  id: string;
  sessionId: string;
  name: string;
  email: string;
  role: Role;
  isActive: boolean;
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 10);
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export async function setSessionCookie(user: {
  id: string;
  name: string;
  email: string;
  role: Role;
}): Promise<string> {
  const now = new Date();
  const session = await prisma.userSession.create({
    data: {
      userId: user.id,
      lastActiveAt: now,
      expiresAt: new Date(now.getTime() + SESSION_MAX_AGE_SECONDS * 1000),
    },
  });

  const token = await signSessionToken({
    userId: user.id,
    sessionId: session.id,
    role: user.role,
    email: user.email,
    name: user.name,
  });

  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: process.env.NODE_ENV === "production",
    maxAge: SESSION_MAX_AGE_SECONDS,
  });

  return session.id;
}

export async function clearSessionCookie(): Promise<string | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  let userId: string | null = null;

  if (token) {
    const payload = await verifySessionToken(token);
    if (payload) {
      userId = payload.userId;
      await prisma.userSession
        .updateMany({
          where: { id: payload.sessionId, revokedAt: null },
          data: { revokedAt: new Date() },
        })
        .catch(() => undefined);
    }
  }

  cookieStore.delete(SESSION_COOKIE_NAME);
  return userId;
}

export async function getCurrentUser(): Promise<AuthenticatedUser | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null;

  const payload = await verifySessionToken(token);
  if (!payload) return null;

  const session = await prisma.userSession.findUnique({
    where: { id: payload.sessionId },
    include: {
      user: {
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          isActive: true,
        },
      },
    },
  });

  if (!session || session.revokedAt !== null || !session.user.isActive) {
    return null;
  }

  const now = new Date();
  if (now > session.expiresAt) {
    return null;
  }

  // Enforce 30-min inactivity timeout except during an active IN_PROGRESS attempt (FR-AUTH-07)
  if (now.getTime() - session.lastActiveAt.getTime() > SESSION_INACTIVITY_MS) {
    const activeAttempt = await prisma.examAttempt.findFirst({
      where: {
        userId: session.userId,
        status: AttemptStatus.IN_PROGRESS,
        expiresAt: { gt: now },
      },
      select: { id: true },
    });

    if (!activeAttempt) {
      await prisma.userSession
        .updateMany({
          where: { id: session.id, revokedAt: null },
          data: { revokedAt: now },
        })
        .catch(() => undefined);
      return null;
    }
  }

  // Throttle lastActiveAt writes to once per minute
  if (now.getTime() - session.lastActiveAt.getTime() > 60_000) {
    await prisma.userSession
      .update({
        where: { id: session.id },
        data: { lastActiveAt: now },
      })
      .catch(() => undefined);
  }

  return {
    ...session.user,
    sessionId: session.id,
  };
}

export function getRoleHomePath(role: Role): string {
  switch (role) {
    case "ADMIN":
      return "/admin";
    case "EXAMINER":
      return "/examiner";
    case "CANDIDATE":
      return "/candidate";
  }
}

export async function requirePageUser(allowedRoles?: Role[]): Promise<AuthenticatedUser> {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }
  if (allowedRoles && !allowedRoles.includes(user.role)) {
    redirect(getRoleHomePath(user.role));
  }
  return user;
}

export async function requireApiUser(
  allowedRoles?: Role[]
): Promise<
  | { user: AuthenticatedUser; errorResponse: null }
  | { user: null; errorResponse: NextResponse }
> {
  const user = await getCurrentUser();
  if (!user) {
    return {
      user: null,
      errorResponse: NextResponse.json(
        { error: "Authentication required" },
        { status: 401 }
      ),
    };
  }
  if (allowedRoles && !allowedRoles.includes(user.role)) {
    return {
      user: null,
      errorResponse: NextResponse.json(
        { error: "Forbidden: insufficient permissions" },
        { status: 403 }
      ),
    };
  }
  return { user, errorResponse: null };
}
