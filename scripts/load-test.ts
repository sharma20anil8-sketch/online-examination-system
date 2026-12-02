/**
 * Concurrency & Idempotency Load Test Script (100 simulated concurrent candidates)
 * Usage: BASE_URL=http://127.0.0.1:3000 npx tsx scripts/load-test.ts
 */
import { PrismaClient, Role } from "@prisma/client";
import bcrypt from "bcryptjs";

const BASE_URL = process.env.BASE_URL ?? "http://127.0.0.1:3000";
const CONCURRENCY = Number(process.env.CONCURRENCY ?? "100");
const prisma = new PrismaClient();

async function loginAs(email: string, password: string): Promise<string> {
  const res = await fetch(`${BASE_URL}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  if (!res.ok) {
    throw new Error(`Login failed for ${email}: ${res.status}`);
  }
  const cookie = res.headers.get("set-cookie");
  if (!cookie) throw new Error(`Missing set-cookie for ${email}`);
  return cookie.split(";")[0];
}

async function run() {
  console.log(`Preparing ${CONCURRENCY} load-test candidates and schedule...`);
  const passwordHash = await bcrypt.hash("LoadTest123!", 6);

  const exam = await prisma.exam.findFirst({
    where: { status: "PUBLISHED" },
    include: { examQuestions: { include: { question: true } } },
  });
  if (!exam || exam.examQuestions.length === 0) {
    throw new Error("No published exam found. Run db:seed first.");
  }

  const examiner = await prisma.user.findFirst({ where: { role: Role.EXAMINER } });
  if (!examiner) throw new Error("No examiner found.");

  const tag = Date.now();
  const candidates = await Promise.all(
    Array.from({ length: CONCURRENCY }).map((_, i) =>
      prisma.user.create({
        data: {
          name: `Load Candidate ${i + 1}`,
          email: `load-${tag}-${i + 1}@oes.edu`,
          passwordHash,
          role: Role.CANDIDATE,
          isActive: true,
        },
      })
    )
  );

  const schedule = await prisma.examSchedule.create({
    data: {
      examId: exam.id,
      createdById: examiner.id,
      title: `Load Test Schedule ${tag}`,
      startTime: new Date(Date.now() - 60_000),
      endTime: new Date(Date.now() + 60 * 60_000),
      status: "ONGOING",
      eligibleCandidates: {
        create: candidates.map((c) => ({ userId: c.id, maxAttempts: 1 })),
      },
    },
  });

  console.log(`Running ${CONCURRENCY} concurrent candidate exam workflows...`);
  const startedAt = Date.now();

  try {
    const results = await Promise.all(
      candidates.map(async (c, idx) => {
        const cookie = await loginAs(c.email, "LoadTest123!");
        const startRes = await fetch(`${BASE_URL}/api/attempts/start`, {
          method: "POST",
          headers: { "Content-Type": "application/json", cookie },
          body: JSON.stringify({ scheduleId: schedule.id }),
        });
        if (!startRes.ok) {
          throw new Error(`Start failed for ${c.email}: ${startRes.status}`);
        }
        const { attemptId } = (await startRes.json()) as { attemptId: string };

        // Save responses for all questions
        for (const eq of exam.examQuestions) {
          const opts = eq.question.options as Array<{ id: string }>;
          const chosen = opts[idx % opts.length]?.id ?? null;
          const saveRes = await fetch(`${BASE_URL}/api/attempts/${attemptId}/responses`, {
            method: "PUT",
            headers: { "Content-Type": "application/json", cookie },
            body: JSON.stringify({
              questionId: eq.questionId,
              selectedOptionId: chosen,
              markedForReview: false,
            }),
          });
          if (!saveRes.ok) {
            throw new Error(`Save failed for ${c.email}: ${saveRes.status}`);
          }
        }

        // Fire 2 simultaneous submit requests to verify idempotency under race conditions
        const [sub1, sub2] = await Promise.all([
          fetch(`${BASE_URL}/api/attempts/${attemptId}/submit`, {
            method: "POST",
            headers: { "Content-Type": "application/json", cookie },
            body: JSON.stringify({ auto: false }),
          }),
          fetch(`${BASE_URL}/api/attempts/${attemptId}/submit`, {
            method: "POST",
            headers: { "Content-Type": "application/json", cookie },
            body: JSON.stringify({ auto: false }),
          }),
        ]);
        if (!sub1.ok || !sub2.ok) {
          throw new Error(`Submit failed for ${c.email}`);
        }
        return attemptId;
      })
    );

    const elapsedMs = Date.now() - startedAt;
    const dbAttempts = await prisma.examAttempt.count({
      where: { scheduleId: schedule.id },
    });
    const dbResults = await prisma.result.count({
      where: { attempt: { scheduleId: schedule.id } },
    });

    console.log(
      `Completed ${results.length} concurrent workflows in ${elapsedMs}ms.`
    );
    console.log(`DB Verification -> Attempts: ${dbAttempts}, Results: ${dbResults}`);

    if (dbAttempts !== CONCURRENCY || dbResults !== CONCURRENCY) {
      throw new Error(
        `Integrity mismatch: expected ${CONCURRENCY} attempts and results, got ${dbAttempts}/${dbResults}`
      );
    }
    console.log("Load test passed and cleaned up.");
  } finally {
    await prisma.activityLog.deleteMany({
      where: { userId: { in: candidates.map((c) => c.id) } },
    });
    await prisma.examAttempt.deleteMany({ where: { scheduleId: schedule.id } });
    await prisma.examSchedule.delete({ where: { id: schedule.id } });
    await prisma.user.deleteMany({
      where: { id: { in: candidates.map((c) => c.id) } },
    });
  }
}

run()
  .catch((err) => {
    console.error("Load test failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
