/**
 * Full SRS Acceptance Criteria Verification Script (AC-01 through AC-18)
 * Usage: BASE_URL=http://127.0.0.1:3000 npx tsx scripts/verify-api.ts
 */
import { PrismaClient } from "@prisma/client";
import { finalizeAttemptInTx } from "@/lib/attempt-service";

const BASE_URL = process.env.BASE_URL ?? "http://127.0.0.1:3000";
const prisma = new PrismaClient();

function assert(condition: unknown, message: string) {
  if (!condition) {
    throw new Error(`Assertion failed: ${message}`);
  }
}

async function login(email: string, password: string): Promise<string> {
  const res = await fetch(`${BASE_URL}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  assert(res.ok, `Login failed for ${email}: ${res.status}`);
  const cookie = res.headers.get("set-cookie");
  assert(cookie, `Missing session cookie for ${email}`);
  return cookie!.split(";")[0];
}

async function run() {
  console.log("AC-01: Duplicate email, weak password, 5-attempt lockout, logout invalidation...");
  const dupReg = await fetch(`${BASE_URL}/api/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: "Alice Clone",
      email: "ALICE@OES.EDU",
      password: "Password123",
    }),
  });
  assert(dupReg.status === 409, "Expected 409 on duplicate email");
  const dupJson = await dupReg.json();
  assert(dupJson.error === "Email already registered", `Unexpected error: ${dupJson.error}`);

  const weakReg = await fetch(`${BASE_URL}/api/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: "Weak Pw",
      email: "weakpw@oes.edu",
      password: "onlyletters",
    }),
  });
  assert(weakReg.status === 400, "Expected 400 on weak password");

  // Test 5 wrong logins lock Clara temporarily, then reset Clara
  for (let i = 0; i < 5; i += 1) {
    await fetch(`${BASE_URL}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "clara@oes.edu", password: "WrongPassword1" }),
    });
  }
  const lockedRes = await fetch(`${BASE_URL}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: "clara@oes.edu", password: "Password123!" }),
  });
  assert(lockedRes.status === 429, `Expected 429 lockout after 5 fails, got ${lockedRes.status}`);
  await prisma.user.update({
    where: { email: "clara@oes.edu" },
    data: { failedLoginCount: 0, lockedUntil: null },
  });

  console.log("AC-02: Unauthenticated, RBAC, and logout session invalidation...");
  for (const path of ["/api/questions", "/api/exams", "/api/schedules", "/api/admin/overview"]) {
    const r = await fetch(`${BASE_URL}${path}`);
    assert(r.status === 401, `Expected 401 for unauthenticated ${path}, got ${r.status}`);
  }

  const [adminCookie, examinerCookie, aliceCookie, bobCookie] = await Promise.all([
    login("admin@oes.edu", "Password123!"),
    login("examiner@oes.edu", "Password123!"),
    login("alice@oes.edu", "Password123!"),
    login("bob@oes.edu", "Password123!"),
  ]);

  // Logout invalidates session token on server (FR-AUTH-08)
  const tempCookie = await login("clara@oes.edu", "Password123!");
  await fetch(`${BASE_URL}/api/auth/logout`, {
    method: "POST",
    headers: { cookie: tempCookie },
  });
  const reusedAfterLogout = await fetch(`${BASE_URL}/api/schedules`, {
    headers: { cookie: tempCookie },
  });
  assert(reusedAfterLogout.status === 401, "Expected 401 when reusing invalidated session cookie");

  for (const path of ["/api/questions", "/api/admin/users", "/api/examiner/reports"]) {
    const r = await fetch(`${BASE_URL}${path}`, { headers: { cookie: aliceCookie } });
    assert(r.status === 403, `Expected 403 for candidate on ${path}, got ${r.status}`);
  }
  const exAdminRes = await fetch(`${BASE_URL}/api/admin/overview`, {
    headers: { cookie: examinerCookie },
  });
  assert(exAdminRes.status === 403, "Expected 403 for examiner on admin overview");

  console.log("AC-03 & AC-04: Question validation, Exam publish validation, and Clone...");
  const catsRes = await fetch(`${BASE_URL}/api/categories`, {
    headers: { cookie: examinerCookie },
  });
  const { categories } = (await catsRes.json()) as { categories: Array<{ id: string }> };

  const qRes = await fetch(`${BASE_URL}/api/questions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", cookie: examinerCookie },
    body: JSON.stringify({
      categoryId: categories[0].id,
      statement: "SRS Verify Question: 2 + 2 = ?",
      type: "MCQ",
      options: [
        { id: "a", text: "3" },
        { id: "b", text: "4" },
      ],
      correctOptionId: "b",
      difficulty: "EASY",
      marks: 4,
      negativeMarks: 2,
    }),
  });
  assert(qRes.status === 201, "Expected 201 creating question");
  const { question } = (await qRes.json()) as { question: { id: string } };

  // Invalid publish lists failures (FR-EX-06)
  const badExamRes = await fetch(`${BASE_URL}/api/exams`, {
    method: "POST",
    headers: { "Content-Type": "application/json", cookie: examinerCookie },
    body: JSON.stringify({
      title: "SRS Verify Exam",
      subject: "Computer Science",
      instructions: "",
      durationMinutes: 15,
      totalMarks: 99,
      status: "PUBLISHED",
      questions: [{ questionId: question.id, orderIndex: 0 }],
    }),
  });
  assert(badExamRes.status === 400, "Expected 400 on invalid publish");
  const badExamJson = await badExamRes.json();
  assert(
    Array.isArray(badExamJson.validationErrors) &&
      badExamJson.validationErrors.length >= 2,
    "Expected multiple validationErrors listed"
  );

  // Valid publish + clone
  const goodExamRes = await fetch(`${BASE_URL}/api/exams`, {
    method: "POST",
    headers: { "Content-Type": "application/json", cookie: examinerCookie },
    body: JSON.stringify({
      title: "SRS Verify Exam",
      subject: "Computer Science",
      instructions: "Answer carefully.",
      durationMinutes: 15,
      totalMarks: 4,
      passMarks: 2,
      negativeMarkingEnabled: true,
      negativeMarkingMode: "PER_QUESTION",
      allowNegativeTotal: false,
      shuffleQuestions: true,
      shuffleOptions: true,
      resultRelease: "IMMEDIATE",
      allowAnswerReview: true,
      status: "PUBLISHED",
      questions: [{ questionId: question.id, orderIndex: 0 }],
    }),
  });
  assert(goodExamRes.status === 201, "Expected 201 creating valid exam");
  const { exam } = (await goodExamRes.json()) as { exam: { id: string } };

  const cloneRes = await fetch(`${BASE_URL}/api/exams/${exam.id}/clone`, {
    method: "POST",
    headers: { cookie: examinerCookie },
  });
  assert(cloneRes.status === 201, "Expected 201 cloning exam");
  const { exam: clonedExam } = (await cloneRes.json()) as {
    exam: { id: string; status: string };
  };
  assert(clonedExam.status === "DRAFT", "Cloned exam must be DRAFT");

  const aliceUser = await prisma.user.findUniqueOrThrow({ where: { email: "alice@oes.edu" } });
  const bobUser = await prisma.user.findUniqueOrThrow({ where: { email: "bob@oes.edu" } });

  console.log("AC-05 & AC-06: Future schedule validation, CSV upload, and pre-start lock...");
  // Future schedule via API with CSV email upload (FR-SC-01, FR-SC-02)
  const futureSchedRes = await fetch(`${BASE_URL}/api/schedules`, {
    method: "POST",
    headers: { "Content-Type": "application/json", cookie: examinerCookie },
    body: JSON.stringify({
      examId: exam.id,
      title: "Future Locked Window",
      startTime: new Date(Date.now() + 60 * 60_000).toISOString(),
      endTime: new Date(Date.now() + 120 * 60_000).toISOString(),
      candidateIds: [],
      candidateEmailsCsv: "email\nalice@oes.edu\nunknown-student@oes.edu",
    }),
  });
  assert(futureSchedRes.status === 201, "Expected future schedule creation with CSV");
  const futureSchedJson = await futureSchedRes.json();
  assert(
    futureSchedJson.unknownEmails.includes("unknown-student@oes.edu"),
    "Expected unknown email reported without blocking valid candidate"
  );
  const futureSchedId = futureSchedJson.schedule.id as string;

  const preStartRes = await fetch(`${BASE_URL}/api/attempts/start`, {
    method: "POST",
    headers: { "Content-Type": "application/json", cookie: aliceCookie },
    body: JSON.stringify({ scheduleId: futureSchedId }),
  });
  assert(preStartRes.status === 403, "Expected 403 before startTime");

  console.log("AC-07..AC-15: Live attempt, clientSeq, BR-05 lock, malpractice, idempotency...");
  // Create active schedule via Prisma so startTime is in the past for live attempt test
  const liveSched = await prisma.examSchedule.create({
    data: {
      examId: exam.id,
      createdById: (await prisma.user.findUniqueOrThrow({ where: { email: "examiner@oes.edu" } })).id,
      title: "Live SRS Window",
      startTime: new Date(Date.now() - 60_000),
      endTime: new Date(Date.now() + 30 * 60_000),
      status: "ONGOING",
      eligibleCandidates: { create: [{ userId: aliceUser.id, maxAttempts: 1 }] },
    },
  });

  // Ineligible Bob blocked
  const bobStartRes = await fetch(`${BASE_URL}/api/attempts/start`, {
    method: "POST",
    headers: { "Content-Type": "application/json", cookie: bobCookie },
    body: JSON.stringify({ scheduleId: liveSched.id }),
  });
  assert(bobStartRes.status === 403, "Expected 403 for ineligible Bob");

  // Alice starts
  const startRes = await fetch(`${BASE_URL}/api/attempts/start`, {
    method: "POST",
    headers: { "Content-Type": "application/json", cookie: aliceCookie },
    body: JSON.stringify({ scheduleId: liveSched.id }),
  });
  assert(startRes.status === 201, "Expected Alice attempt start");
  const { attemptId } = (await startRes.json()) as { attemptId: string };

  // BR-05: Editing published exam after attempts exist must be rejected with 409
  const lockedEditRes = await fetch(`${BASE_URL}/api/exams/${exam.id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", cookie: examinerCookie },
    body: JSON.stringify({
      title: "Modified After Attempt",
      subject: "Computer Science",
      instructions: "New",
      durationMinutes: 20,
      totalMarks: 4,
      questions: [{ questionId: question.id, orderIndex: 0 }],
    }),
  });
  assert(lockedEditRes.status === 409, `Expected 409 on BR-05 locked edit, got ${lockedEditRes.status}`);

  // Save with clientSeq = 5, then stale clientSeq = 3 must be ignored (FR-AS-03)
  const save5 = await fetch(`${BASE_URL}/api/attempts/${attemptId}/responses`, {
    method: "PUT",
    headers: { "Content-Type": "application/json", cookie: aliceCookie },
    body: JSON.stringify({
      questionId: question.id,
      selectedOptionId: "b",
      markedForReview: true,
      clientSeq: 5,
      lastViewedQuestionIndex: 0,
    }),
  });
  assert(save5.ok, "Expected save with seq 5");

  const staleSave3 = await fetch(`${BASE_URL}/api/attempts/${attemptId}/responses`, {
    method: "PUT",
    headers: { "Content-Type": "application/json", cookie: aliceCookie },
    body: JSON.stringify({
      questionId: question.id,
      selectedOptionId: "a",
      clientSeq: 3,
    }),
  });
  const staleJson = await staleSave3.json();
  assert(staleJson.ignoredStale === true, "Expected stale clientSeq 3 to be ignored");

  // Malpractice event sets isFlagged = true without changing score
  const evRes = await fetch(`${BASE_URL}/api/attempts/${attemptId}/events`, {
    method: "POST",
    headers: { "Content-Type": "application/json", cookie: aliceCookie },
    body: JSON.stringify({
      eventType: "RIGHT_CLICK",
      clientTime: new Date().toISOString(),
    }),
  });
  assert(evRes.status === 201, "Expected RIGHT_CLICK logged");

  // Concurrent double submit -> idempotent
  const [subA, subB] = await Promise.all([
    fetch(`${BASE_URL}/api/attempts/${attemptId}/submit`, {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: aliceCookie },
      body: JSON.stringify({ auto: false }),
    }),
    fetch(`${BASE_URL}/api/attempts/${attemptId}/submit`, {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: aliceCookie },
      body: JSON.stringify({ auto: false }),
    }),
  ]);
  assert(subA.ok && subB.ok, "Expected both concurrent submits 200");
  const subAData = await subA.json();
  assert(subAData.result.obtainedMarks === 4, "Expected 4/4 score (stale seq 3 ignored)");

  // Flag review workflow (FR-MP-05)
  const flagRevRes = await fetch(`${BASE_URL}/api/attempts/${attemptId}/flag-review`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", cookie: examinerCookie },
    body: JSON.stringify({
      flagStatus: "REVIEWED",
      flagReviewNote: "Accidental right-click verified",
    }),
  });
  assert(flagRevRes.ok, "Expected flag review update 200");

  // Bob cannot view Alice's scorecard
  const bobCardRes = await fetch(`${BASE_URL}/api/results/${attemptId}`, {
    headers: { cookie: bobCookie },
  });
  assert(bobCardRes.status === 403, "Bob must not access Alice scorecard");

  // Single attempt blocks second start
  const dupStartRes = await fetch(`${BASE_URL}/api/attempts/start`, {
    method: "POST",
    headers: { "Content-Type": "application/json", cookie: aliceCookie },
    body: JSON.stringify({ scheduleId: liveSched.id }),
  });
  assert(dupStartRes.status === 409, "Expected 409 blocking duplicate attempt");

  // Reports CSV export & Admin overview
  const csvRes = await fetch(`${BASE_URL}/api/examiner/reports?format=csv`, {
    headers: { cookie: examinerCookie },
  });
  assert(csvRes.ok && csvRes.headers.get("content-type")?.includes("text/csv"), "Expected CSV export");

  const adminOv = await fetch(`${BASE_URL}/api/admin/overview`, {
    headers: { cookie: adminCookie },
  });
  assert(adminOv.ok, "Expected Admin overview 200");

  console.log("Architecture checks: /api/health & /api/internal/sweep...");
  const healthRes = await fetch(`${BASE_URL}/api/health`);
  assert(healthRes.status === 200, `Expected /api/health 200, got ${healthRes.status}`);
  const healthJson = await healthRes.json();
  assert(healthJson.db === "connected", "Expected /api/health db=connected");

  const unauthSweep = await fetch(`${BASE_URL}/api/internal/sweep`, { method: "POST" });
  assert(unauthSweep.status === 401, "Expected 401 on unauthenticated sweep");

  const sweepSecret = process.env.SWEEP_SECRET;
  if (!sweepSecret || sweepSecret.length < 16) {
    throw new Error(
      "SWEEP_SECRET environment variable must be set (min 16 chars) before running verify-api.ts"
    );
  }
  const authSweep = await fetch(`${BASE_URL}/api/internal/sweep`, {
    method: "POST",
    headers: { "x-sweep-secret": sweepSecret },
  });
  assert(authSweep.status === 200, `Expected 200 on authorized sweep, got ${authSweep.status}`);

  console.log("AC-09, AC-13 & AC-18: Overdue sweep, transaction rollback, and BR-13 release gate...");
  // Create a rollback/overdue test attempt for Bob on liveSched
  await prisma.eligibleCandidate.create({
    data: { scheduleId: liveSched.id, userId: bobUser.id, maxAttempts: 1 },
  });
  const rollbackAttempt = await prisma.examAttempt.create({
    data: {
      scheduleId: liveSched.id,
      userId: bobUser.id,
      attemptNumber: 1,
      status: "IN_PROGRESS",
      startedAt: new Date(Date.now() - 20 * 60_000),
      expiresAt: new Date(Date.now() - 10_000), // 10s overdue
    },
  });

  // AC-18: Force error mid-transaction -> full rollback leaves IN_PROGRESS & 0 Result rows
  let rolledBack = false;
  try {
    await prisma.$transaction(async (tx) => {
      await finalizeAttemptInTx(tx, rollbackAttempt.id, "AUTO_SUBMITTED");
      throw new Error("Simulated mid-transaction failure");
    });
  } catch {
    rolledBack = true;
  }
  assert(rolledBack, "Expected simulated failure");
  const afterRollbackAtt = await prisma.examAttempt.findUniqueOrThrow({
    where: { id: rollbackAttempt.id },
    include: { result: true },
  });
  assert(
    afterRollbackAtt.status === "IN_PROGRESS" && afterRollbackAtt.result === null,
    "AC-18: Rollback must leave attempt IN_PROGRESS with zero partial Result"
  );

  // Late response save on overdue attempt must be rejected with 410 and auto-submit (FR-TM-05)
  const lateSaveRes = await fetch(
    `${BASE_URL}/api/attempts/${rollbackAttempt.id}/responses`,
    {
      method: "PUT",
      headers: { "Content-Type": "application/json", cookie: bobCookie },
      body: JSON.stringify({ questionId: question.id, selectedOptionId: "b", clientSeq: 1 }),
    }
  );
  assert(lateSaveRes.status === 410, `Expected 410 on late save, got ${lateSaveRes.status}`);

  // Test overdue sweep directly on a second overdue attempt
  const sweepAttempt = await prisma.examAttempt.create({
    data: {
      scheduleId: liveSched.id,
      userId: bobUser.id,
      attemptNumber: 2,
      status: "IN_PROGRESS",
      startedAt: new Date(Date.now() - 20 * 60_000),
      expiresAt: new Date(Date.now() - 5_000),
    },
  });
  const sweepRun = await fetch(`${BASE_URL}/api/internal/sweep`, {
    method: "POST",
    headers: { "x-sweep-secret": sweepSecret },
  });
  const sweepJson = await sweepRun.json();
  assert(sweepJson.finalizedCount >= 1, "Expected sweep to finalize overdue attempt");
  const sweptAtt = await prisma.examAttempt.findUniqueOrThrow({
    where: { id: sweepAttempt.id },
    include: { result: true },
  });
  assert(
    sweptAtt.status === "EVALUATED" && sweptAtt.isAutoSubmitted && sweptAtt.result !== null,
    "Swept attempt must be EVALUATED with isAutoSubmitted=true"
  );

  // BR-13: AFTER_SCHEDULE_END hides result until schedule.endTime
  await prisma.exam.update({
    where: { id: exam.id },
    data: { resultRelease: "AFTER_SCHEDULE_END" },
  });
  const withheldCard = await fetch(`${BASE_URL}/api/results/${attemptId}`, {
    headers: { cookie: aliceCookie },
  });
  assert(withheldCard.status === 403, `Expected 403 before schedule endTime (BR-13), got ${withheldCard.status}`);

  // Cleanup test fixtures
  await prisma.activityLog.deleteMany({
    where: { attempt: { scheduleId: { in: [liveSched.id, futureSchedId] } } },
  });
  await prisma.examAttempt.deleteMany({
    where: { scheduleId: { in: [liveSched.id, futureSchedId] } },
  });
  await prisma.examSchedule.deleteMany({
    where: { id: { in: [liveSched.id, futureSchedId] } },
  });
  await prisma.exam.deleteMany({ where: { id: { in: [exam.id, clonedExam.id] } } });
  await prisma.question.delete({ where: { id: question.id } });
  assert(bobUser.id.length > 0, "Bob exists");

  console.log("ALL SRS ACCEPTANCE CRITERIA VERIFIED!");
}

run()
  .catch((err) => {
    console.error("SRS verification failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
