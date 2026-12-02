import { NextRequest, NextResponse } from "next/server";
import { ActivityEventType, AttemptStatus, Prisma, Role } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requireApiUser } from "@/lib/auth";
import { getBooleanSetting } from "@/lib/audit";

export async function GET(request: NextRequest) {
  const { errorResponse } = await requireApiUser([Role.ADMIN]);
  if (errorResponse) return errorResponse;

  const { searchParams } = new URL(request.url);
  const logUserId = searchParams.get("userId")?.trim() ?? "";
  const logEventType = searchParams.get("eventType")?.trim() ?? "";
  const logFrom = searchParams.get("from")?.trim() ?? "";
  const logTo = searchParams.get("to")?.trim() ?? "";

  const logWhere: Prisma.ActivityLogWhereInput = {
    ...(logUserId ? { userId: logUserId } : {}),
    ...(logEventType &&
    Object.values(ActivityEventType).includes(logEventType as ActivityEventType)
      ? { eventType: logEventType as ActivityEventType }
      : {}),
    ...(logFrom || logTo
      ? {
          createdAt: {
            ...(logFrom && !Number.isNaN(Date.parse(logFrom))
              ? { gte: new Date(logFrom) }
              : {}),
            ...(logTo && !Number.isNaN(Date.parse(logTo))
              ? { lte: new Date(logTo) }
              : {}),
          },
        }
      : {}),
  };

  const [
    totalUsers,
    activeUsers,
    roleCounts,
    totalQuestions,
    totalExams,
    schedules,
    activeAttempts,
    results,
    recentLogs,
    allowCandidateSelfRegistration,
  ] = await Promise.all([
    prisma.user.count(),
    prisma.user.count({ where: { isActive: true } }),
    prisma.user.groupBy({ by: ["role"], _count: { role: true } }),
    prisma.question.count({ where: { isArchived: false } }),
    prisma.exam.count(),
    prisma.examSchedule.findMany({
      include: {
        exam: { select: { title: true, durationMinutes: true } },
        _count: { select: { eligibleCandidates: true, attempts: true } },
      },
      orderBy: { startTime: "desc" },
    }),
    prisma.examAttempt.findMany({
      where: { status: AttemptStatus.IN_PROGRESS },
      include: {
        user: { select: { id: true, name: true, email: true } },
        schedule: {
          select: {
            id: true,
            title: true,
            exam: { select: { title: true } },
          },
        },
        _count: { select: { responses: true, activityLogs: true } },
      },
      orderBy: { startedAt: "desc" },
    }),
    prisma.result.findMany({
      select: { obtainedMarks: true, totalMarks: true, passed: true },
    }),
    prisma.activityLog.findMany({
      where: logWhere,
      take: 100,
      orderBy: { createdAt: "desc" },
      include: {
        user: { select: { id: true, name: true, email: true, role: true } },
        attempt: {
          select: {
            id: true,
            schedule: { select: { title: true } },
          },
        },
      },
    }),
    getBooleanSetting("allowCandidateSelfRegistration", true),
  ]);

  const now = new Date();
  const ongoingSchedules = schedules.filter(
    (s) => s.status !== "CANCELLED" && s.startTime <= now && s.endTime >= now
  ).length;
  const scheduledUpcoming = schedules.filter(
    (s) => s.status !== "CANCELLED" && s.startTime > now
  ).length;
  const completedSchedules = schedules.filter(
    (s) => s.status === "COMPLETED" || (s.status !== "CANCELLED" && s.endTime < now)
  ).length;

  const averageScorePct =
    results.length > 0
      ? Math.round(
          (results.reduce(
            (acc, r) => acc + (r.totalMarks > 0 ? (r.obtainedMarks / r.totalMarks) * 100 : 0),
            0
          ) /
            results.length) *
            10
        ) / 10
      : 0;

  const passResults = results.filter((r) => r.passed !== null);
  const passRatePct =
    passResults.length > 0
      ? Math.round(
          (passResults.filter((r) => r.passed).length / passResults.length) * 1000
        ) / 10
      : 0;

  return NextResponse.json({
    stats: {
      totalUsers,
      activeUsers,
      roleCounts: roleCounts.map((r) => ({ role: r.role, count: r._count.role })),
      totalQuestions,
      totalExams,
      totalSchedules: schedules.length,
      ongoingSchedules,
      scheduledUpcoming,
      completedSchedules,
      totalEvaluatedAttempts: results.length,
      averageScorePct,
      passRatePct,
      allowCandidateSelfRegistration,
    },
    activeAttempts,
    recentLogs,
  });
}
