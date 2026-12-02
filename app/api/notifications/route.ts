import { NextRequest, NextResponse } from "next/server";
import { Role } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireApiUser } from "@/lib/auth";
import { syncUpcomingRemindersForUser } from "@/lib/reminders";

export async function GET() {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  if (user.role === Role.CANDIDATE) {
    await syncUpcomingRemindersForUser(user.id).catch(() => undefined);
  }

  const notifications = await prisma.notification.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: "desc" },
    take: 30,
  });

  const unreadCount = notifications.filter((n) => !n.isRead).length;
  return NextResponse.json({ notifications, unreadCount });
}

const markReadSchema = z.object({
  id: z.string().optional(),
  markAll: z.boolean().optional(),
});

export async function PATCH(request: NextRequest) {
  const { user, errorResponse } = await requireApiUser();
  if (errorResponse) return errorResponse;

  const body = await request.json();
  const parsed = markReadSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  if (parsed.data.markAll) {
    await prisma.notification.updateMany({
      where: { userId: user.id, isRead: false },
      data: { isRead: true },
    });
  } else if (parsed.data.id) {
    await prisma.notification.updateMany({
      where: { id: parsed.data.id, userId: user.id },
      data: { isRead: true },
    });
  }

  return NextResponse.json({ ok: true });
}
