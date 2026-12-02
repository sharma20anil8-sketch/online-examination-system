import { SignJWT, jwtVerify } from "jose";
import type { Role } from "@prisma/client";

export const SESSION_COOKIE_NAME = "oes_session";
export const SESSION_MAX_AGE_SECONDS = 60 * 60 * 12; // 12 hours max lifetime
export const SESSION_INACTIVITY_MS = 30 * 60 * 1000; // 30 minutes inactivity timeout (FR-AUTH-07)

export interface SessionPayload {
  userId: string;
  sessionId: string;
  role: Role;
  email: string;
  name: string;
}

export function getAuthSecret(): Uint8Array {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 16) {
    throw new Error("AUTH_SECRET environment variable must be set (min 16 chars).");
  }
  return new TextEncoder().encode(secret);
}

export async function signSessionToken(payload: SessionPayload): Promise<string> {
  const secret = getAuthSecret();
  return new SignJWT({
    sid: payload.sessionId,
    role: payload.role,
    email: payload.email,
    name: payload.name,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(payload.userId)
    .setIssuedAt()
    .setExpirationTime(`${SESSION_MAX_AGE_SECONDS}s`)
    .sign(secret);
}

export async function verifySessionToken(token: string): Promise<SessionPayload | null> {
  const secret = getAuthSecret();
  try {
    const { payload } = await jwtVerify(token, secret);
    if (
      !payload.sub ||
      typeof payload.role !== "string" ||
      typeof payload.sid !== "string"
    ) {
      return null;
    }
    return {
      userId: payload.sub,
      sessionId: payload.sid,
      role: payload.role as Role,
      email: typeof payload.email === "string" ? payload.email : "",
      name: typeof payload.name === "string" ? payload.name : "",
    };
  } catch {
    return null;
  }
}
