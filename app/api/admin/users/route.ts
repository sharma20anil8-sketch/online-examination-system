import { NextRequest, NextResponse } from "next/server";
import { ActivityEventType, Role } from "@prisma/client";
import { prisma } from "@/lib/db";
import { hashPassword, requireApiUser } from "@/lib/auth";
import { logActivity } from "@/lib/audit";
import { adminCreateUserSchema } from "@/lib/validation";

export async function GET(request: NextRequest) {
  const { errorResponse } = await requireApiUser([Role.ADMIN, Role.EXAMINER]);
  if (errorResponse) return errorResponse;

  const { searchParams } = new URL(request.url);
  const roleParam = searchParams.get("role");
  const statusParam = searchParams.get("status");
  const search = searchParams.get("search")?.trim().slice(0, 100) ?? "";

  const users = await prisma.user.findMany({
    where: {
      ...(roleParam && ["ADMIN", "EXAMINER", "CANDIDATE"].includes(roleParam)
        ? { role: roleParam as Role }
        : {}),
      ...(statusParam === "active"
        ? { isActive: true }
        : statusParam === "inactive"
          ? { isActive: false }
          : {}),
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: "insensitive" } },
              { email: { contains: search, mode: "insensitive" } },
            ],
          }
        : {}),
    },
    orderBy: [{ createdAt: "desc" }],
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      isActive: true,
      lockedUntil: true,
      createdAt: true,
    },
  });

  return NextResponse.json({ users });
}

export async function POST(request: NextRequest) {
  const { user: adminUser, errorResponse } = await requireApiUser([Role.ADMIN]);
  if (errorResponse) return errorResponse;

  try {
    const body = await request.json();
    const parsed = adminCreateUserSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid user payload" },
        { status: 400 }
      );
    }

    const existing = await prisma.user.findUnique({
      where: { email: parsed.data.email },
      select: { id: true },
    });
    if (existing) {
      return NextResponse.json(
        { error: "Email already registered" },
        { status: 409 }
      );
    }

    const passwordHash = await hashPassword(parsed.data.password);
    const created = await prisma.user.create({
      data: {
        name: parsed.data.name,
        email: parsed.data.email,
        passwordHash,
        role: parsed.data.role,
        isActive: parsed.data.isActive,
      },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        isActive: true,
        createdAt: true,
      },
    });

    await logActivity({
      userId: adminUser.id,
      eventType: ActivityEventType.USER_CREATED,
      details: { createdUserId: created.id, role: created.role, email: created.email },
    });

    return NextResponse.json({ user: created }, { status: 201 });
  } catch (error) {
    console.error("Admin create user error:", error);
    return NextResponse.json(
      { error: "Failed to create user" },
      { status: 500 }
    );
  }
}
