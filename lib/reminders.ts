import { NotificationType, ScheduleStatus } from "@prisma/client";
import { prisma } from "@/lib/db";

/**
 * Parses candidate emails from a CSV string (max 1 MB, max 1000 rows, email column required).
 */
export function parseCandidateEmailsCsv(csvText: string): {
  emails: string[];
  error: string | null;
} {
  if (Buffer.byteLength(csvText, "utf8") > 1024 * 1024) {
    return { emails: [], error: "CSV upload must be at most 1 MB." };
  }

  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length === 0) {
    return { emails: [], error: "CSV file is empty." };
  }
  if (lines.length > 1001) {
    return { emails: [], error: "CSV upload may contain at most 1000 rows." };
  }

  const headerCols = lines[0].split(",").map((c) => c.trim().toLowerCase());
  const emailColIdx = headerCols.findIndex(
    (c) => c === "email" || c === "e-mail" || c === "candidate_email"
  );

  let startRow = 1;
  let colIdx = emailColIdx;

  // Support single-column email list without header if first row itself looks like an email
  if (colIdx === -1) {
    if (lines[0].includes("@") && headerCols.length === 1) {
      colIdx = 0;
      startRow = 0;
    } else {
      return {
        emails: [],
        error: "CSV must include an 'email' column header.",
      };
    }
  }

  const emails = new Set<string>();
  for (let i = startRow; i < lines.length; i += 1) {
    const cols = lines[i].split(",").map((c) => c.trim());
    const raw = (cols[colIdx] ?? "").replace(/^["']|["']$/g, "").toLowerCase();
    if (raw) emails.add(raw);
  }

  return { emails: Array.from(emails), error: null };
}

/**
 * Generates deduplicated 24-hour and 1-hour reminder notifications for upcoming
 * scheduled exams eligible to the user (FR-SC-06).
 */
export async function syncUpcomingRemindersForUser(userId: string): Promise<void> {
  const now = new Date();
  const in24Hours = new Date(now.getTime() + 24 * 60 * 60 * 1000);

  const upcoming = await prisma.examSchedule.findMany({
    where: {
      status: { in: [ScheduleStatus.SCHEDULED, ScheduleStatus.ONGOING] },
      startTime: { gt: now, lte: in24Hours },
      eligibleCandidates: { some: { userId } },
    },
    select: {
      id: true,
      title: true,
      startTime: true,
      exam: { select: { title: true } },
    },
  });

  if (upcoming.length === 0) return;

  const existing = await prisma.notification.findMany({
    where: {
      userId,
      scheduleId: { in: upcoming.map((u) => u.id) },
      type: { in: [NotificationType.REMINDER_24H, NotificationType.REMINDER_1H] },
    },
    select: { scheduleId: true, type: true },
  });

  const existingKeys = new Set(existing.map((e) => `${e.scheduleId}:${e.type}`));
  const toCreate: Array<{
    userId: string;
    scheduleId: string;
    title: string;
    message: string;
    type: NotificationType;
    link: string;
  }> = [];

  for (const s of upcoming) {
    const msUntilStart = s.startTime.getTime() - now.getTime();
    if (
      msUntilStart <= 24 * 60 * 60 * 1000 &&
      !existingKeys.has(`${s.id}:${NotificationType.REMINDER_24H}`)
    ) {
      toCreate.push({
        userId,
        scheduleId: s.id,
        title: `24h Reminder: ${s.exam.title}`,
        message: `${s.title} starts within 24 hours (${s.startTime.toLocaleString()}).`,
        type: NotificationType.REMINDER_24H,
        link: `/exam/${s.id}`,
      });
    }
    if (
      msUntilStart <= 60 * 60 * 1000 &&
      !existingKeys.has(`${s.id}:${NotificationType.REMINDER_1H}`)
    ) {
      toCreate.push({
        userId,
        scheduleId: s.id,
        title: `1h Reminder: ${s.exam.title}`,
        message: `${s.title} starts in less than 1 hour (${s.startTime.toLocaleString()}).`,
        type: NotificationType.REMINDER_1H,
        link: `/exam/${s.id}`,
      });
    }
  }

  if (toCreate.length > 0) {
    await prisma.notification.createMany({ data: toCreate });
  }
}
