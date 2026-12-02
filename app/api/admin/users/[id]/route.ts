import { NextRequest, NextResponse } from "next/server";
import { ActivityEventType, Role } from "@prisma/client";
import { prisma } from "@/lib/db";
import { hashPassword, requireApiUser } from "@/lib/auth";
import { logActivity } from "@/lib/audit";
import { adminUpdateUserSchema } from "@/lib/validation";

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { user: adminUser, errorResponse } = await requireApiUser([Role.ADMIN]);
  if (errorResponse) return errorResponse;

  const { id } = await context.params;
  try {
    const body = await request.json();
    const parsed = adminUpdateUserSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid update payload" },
        { status: 400 }
      );
    }

    const target = await prisma.user.findUnique({ where: { id } });
    if (!target) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    if (id === adminUser.id && parsed.data.isActive === false) {
      return NextResponse.json(
        { error: "Administrators cannot deactivate their own account." },
        { status: 400 }
      );
    }

    if (id === adminUser.id && parsed.data.role && parsed.data.role !== Role.ADMIN) {
      return NextResponse.json(
        { error: "Administrators cannot downgrade their own role." },
        { status: 400 }
      );
    }

    // FR-AUTH-11: Prevent deactivating or downgrading the last remaining active admin
    if (
      target.role === Role.ADMIN &&
      target.isActive &&
      (parsed.data.isActive === false ||
        (parsed.data.role && parsed.data.role !== Role.ADMIN))
    ) {
      const otherActiveAdmins = await prisma.user.count({
        where: { role: Role.ADMIN, isActive: true, id: { not: id } },
      });
      if (otherActiveAdmins === 0) {
        return NextResponse.json(
          { error: "Cannot deactivate or downgrade the last remaining active administrator." },
          { status: 400 }
        );
      }
    }

    const updateData: {
      name?: string;
      role?: Role;
      isActive?: boolean;
      passwordHash?: string;
      failedLoginCount?: number;
      lockedUntil?: null;
    } = {};

    if (parsed.data.name !== undefined) updateData.name = parsed.data.name;
    if (parsed.data.role !== undefined) updateData.role = parsed.data.role;
    if (parsed.data.isActive !== undefined) {
      updateData.isActive = parsed.data.isActive;
      if (parsed.data.isActive) {
        updateData.failedLoginCount = 0;
        updateData.lockedUntil = null;
      }
    }
    if (parsed.data.password !== undefined) {
      updateData.passwordHash = await hashPassword(parsed.data.password);
    }

    const updated = await prisma.user.update({
      where: { id },
      data: updateData,
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        isActive: true,
        createdAt: true,
      },
    });

    // SEC-12: Deactivated accounts lose access immediately
    if (parsed.data.isActive === false) {
      await prisma.userSession.updateMany({
        where: { userId: id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }

    await logActivity({
      userId: adminUser.id,
      eventType: ActivityEventType.USER_UPDATED,
      details: { targetUserId: updated.id, changes: Object.keys(updateData) },
    });

    return NextResponse.json({ user: updated });
  } catch (error) {
    console.error("Admin update user error:", error);
    return NextResponse.json(
      { error: "Failed to update user" },
      { status: 500 }
    );
  }
}
