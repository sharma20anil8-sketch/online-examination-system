import type { ActivityEventType, NotificationType, Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";

export async function logActivity(params: {
  attemptId?: string | null;
  userId?: string | null;
  eventType: ActivityEventType;
  details?: Record<string, unknown>;
}) {
  return prisma.activityLog.create({
    data: {
      attemptId: params.attemptId ?? null,
      userId: params.userId ?? null,
      eventType: params.eventType,
      details: (params.details ?? {}) as Prisma.InputJsonValue,
    },
  });
}

export async function notifyUsers(params: {
  userIds: string[];
  title: string;
  message: string;
  type: NotificationType;
  link?: string | null;
}) {
  if (params.userIds.length === 0) return;
  const uniqueIds = Array.from(new Set(params.userIds));
  await prisma.notification.createMany({
    data: uniqueIds.map((userId) => ({
      userId,
      title: params.title,
      message: params.message,
      type: params.type,
      link: params.link ?? null,
    })),
  });
}

export async function getBooleanSetting(key: string, fallback: boolean): Promise<boolean> {
  const row = await prisma.systemSetting.findUnique({ where: { key } });
  if (!row) return fallback;
  return row.value === "true";
}
