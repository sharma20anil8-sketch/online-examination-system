import { afterEach, beforeEach, describe, expect, it } from "vitest";
import bcrypt from "bcryptjs";
import { getAuthSecret, signSessionToken, verifySessionToken } from "@/lib/session";

describe("session JWT & password hashing", () => {
  const originalAuthSecret = process.env.AUTH_SECRET;

  beforeEach(() => {
    process.env.AUTH_SECRET = "test-auth-secret-minimum-32-chars-ok";
  });

  afterEach(() => {
    if (originalAuthSecret === undefined) {
      delete process.env.AUTH_SECRET;
    } else {
      process.env.AUTH_SECRET = originalAuthSecret;
    }
  });

  it("signs and verifies valid session token payload with sessionId", async () => {
    const token = await signSessionToken({
      userId: "user-123",
      sessionId: "sess-abc",
      role: "CANDIDATE",
      email: "alice@oes.edu",
      name: "Alice",
    });

    const verified = await verifySessionToken(token);
    expect(verified).toEqual({
      userId: "user-123",
      sessionId: "sess-abc",
      role: "CANDIDATE",
      email: "alice@oes.edu",
      name: "Alice",
    });
  });

  it("rejects tampered tokens", async () => {
    const token = await signSessionToken({
      userId: "user-123",
      sessionId: "sess-abc",
      role: "CANDIDATE",
      email: "alice@oes.edu",
      name: "Alice",
    });
    const parts = token.split(".");
    const tampered = `${parts[0]}.${parts[1]}.invalid_signature`;
    const verified = await verifySessionToken(tampered);
    expect(verified).toBeNull();
  });

  it("throws when AUTH_SECRET is missing or too short (no fallback secret)", async () => {
    const token = await signSessionToken({
      userId: "user-123",
      sessionId: "sess-abc",
      role: "CANDIDATE",
      email: "alice@oes.edu",
      name: "Alice",
    });

    delete process.env.AUTH_SECRET;
    expect(() => getAuthSecret()).toThrow(/AUTH_SECRET/);
    await expect(
      signSessionToken({
        userId: "user-123",
        sessionId: "sess-abc",
        role: "CANDIDATE",
        email: "alice@oes.edu",
        name: "Alice",
      })
    ).rejects.toThrow(/AUTH_SECRET/);
    await expect(verifySessionToken(token)).rejects.toThrow(/AUTH_SECRET/);

    process.env.AUTH_SECRET = "too-short";
    expect(() => getAuthSecret()).toThrow(/AUTH_SECRET/);
    await expect(verifySessionToken(token)).rejects.toThrow(/AUTH_SECRET/);
  });

  it("hashes and verifies passwords with bcrypt", async () => {
    const hash = await bcrypt.hash("Password123!", 4);
    expect(hash).not.toBe("Password123!");
    expect(await bcrypt.compare("Password123!", hash)).toBe(true);
    expect(await bcrypt.compare("WrongPassword1", hash)).toBe(false);
  });
});
