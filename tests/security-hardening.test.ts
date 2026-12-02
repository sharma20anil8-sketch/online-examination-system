import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { AttemptStatus, ExamStatus, Role, ScheduleStatus } from "@prisma/client";

const mocks = vi.hoisted(() => ({
  requireApiUser: vi.fn(),
  finalizeAttemptAndEvaluate: vi.fn(),
  logActivity: vi.fn(),
  prisma: {
    examAttempt: {
      findUnique: vi.fn(),
      findMany: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
      create: vi.fn(),
    },
    examSchedule: {
      findUnique: vi.fn(),
      findMany: vi.fn(),
    },
    candidateResponse: {
      findUnique: vi.fn(),
      upsert: vi.fn(),
    },
    result: {
      findUnique: vi.fn(),
      upsert: vi.fn(),
    },
    activityLog: {
      create: vi.fn(),
    },
    notification: {
      create: vi.fn(),
      findMany: vi.fn(),
      createMany: vi.fn(),
    },
    $transaction: vi.fn(),
  },
}));

vi.mock("@/lib/auth", () => ({
  requireApiUser: mocks.requireApiUser,
}));

vi.mock("@/lib/db", () => ({
  prisma: mocks.prisma,
}));

vi.mock("@/lib/audit", () => ({
  logActivity: mocks.logActivity,
  notifyUsers: vi.fn(),
  getBooleanSetting: vi.fn(),
}));

vi.mock("@/lib/attempt-service", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/attempt-service")>();
  return {
    ...actual,
    finalizeAttemptAndEvaluate: mocks.finalizeAttemptAndEvaluate,
  };
});

import { POST as submitPOST } from "@/app/api/attempts/[attemptId]/submit/route";
import { PUT as responsesPUT } from "@/app/api/attempts/[attemptId]/responses/route";
import { GET as attemptGET } from "@/app/api/attempts/[attemptId]/route";
import { GET as scheduleGET } from "@/app/api/schedules/[id]/route";
import { GET as resultGET } from "@/app/api/results/[attemptId]/route";
import { POST as sweepPOST } from "@/app/api/internal/sweep/route";
import {
  finalizeAttemptInTx,
  startOrResumeAttemptInTx,
} from "@/lib/attempt-service";

const candidateUser = {
  id: "cand-1",
  sessionId: "sess-1",
  name: "Alice",
  email: "alice@oes.edu",
  role: Role.CANDIDATE,
  isActive: true,
};

const examinerUser = {
  id: "examiner-1",
  sessionId: "sess-ex",
  name: "Dr. Bob",
  email: "examiner@oes.edu",
  role: Role.EXAMINER,
  isActive: true,
};

const fullResultFixture = {
  id: "res-1",
  attemptId: "att-1",
  totalMarks: 10,
  obtainedMarks: 10,
  percentage: 100,
  correctCount: 1,
  incorrectCount: 0,
  unansweredCount: 0,
  passed: true,
  questionScores: [
    {
      questionId: "q-1",
      selectedOptionId: "b",
      correctOptionId: "b",
      isCorrect: true,
      awardedMarks: 10,
    },
  ],
  evaluatedAt: new Date("2026-12-01T10:15:00.000Z"),
};

describe("Priority 1: answer-key release & review restrictions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.logActivity.mockResolvedValue(undefined);
    mocks.requireApiUser.mockResolvedValue({
      user: candidateUser,
      errorResponse: null,
    });
  });

  it("hides result completely on POST /submit (normal and auto) when AFTER_SCHEDULE_END and before endTime", async () => {
    const futureEnd = new Date(Date.now() + 60 * 60_000);
    mocks.prisma.examAttempt.findUnique.mockResolvedValue({
      id: "att-1",
      userId: candidateUser.id,
      expiresAt: new Date(Date.now() + 10 * 60_000),
      status: AttemptStatus.IN_PROGRESS,
      schedule: {
        endTime: futureEnd,
        exam: {
          resultRelease: "AFTER_SCHEDULE_END",
          allowAnswerReview: true,
        },
      },
    });
    mocks.finalizeAttemptAndEvaluate.mockResolvedValue({
      alreadySubmitted: false,
      status: AttemptStatus.EVALUATED,
      result: fullResultFixture,
    });

    const normalRes = await submitPOST(
      new NextRequest("http://localhost:3000/api/attempts/att-1/submit", {
        method: "POST",
        body: JSON.stringify({ auto: false }),
      }),
      { params: Promise.resolve({ attemptId: "att-1" }) }
    );
    expect(normalRes.status).toBe(200);
    const normalJson = await normalRes.json();
    expect(normalJson.resultReleased).toBe(false);
    expect(normalJson.result).toBeNull();

    const autoRes = await submitPOST(
      new NextRequest("http://localhost:3000/api/attempts/att-1/submit", {
        method: "POST",
        body: JSON.stringify({ auto: true }),
      }),
      { params: Promise.resolve({ attemptId: "att-1" }) }
    );
    expect(autoRes.status).toBe(200);
    const autoJson = await autoRes.json();
    expect(autoJson.resultReleased).toBe(false);
    expect(autoJson.result).toBeNull();
  });

  it("strips questionScores on POST /submit (including 410 auto-submit) when allowAnswerReview is false", async () => {
    mocks.prisma.examAttempt.findUnique.mockResolvedValue({
      id: "att-1",
      userId: candidateUser.id,
      expiresAt: new Date(Date.now() - 20_000), // past 5s grace
      status: AttemptStatus.IN_PROGRESS,
      schedule: {
        endTime: new Date(Date.now() + 60_000),
        exam: {
          resultRelease: "IMMEDIATE",
          allowAnswerReview: false,
        },
      },
    });
    mocks.finalizeAttemptAndEvaluate.mockResolvedValue({
      alreadySubmitted: false,
      status: AttemptStatus.AUTO_SUBMITTED,
      result: fullResultFixture,
    });

    const lateManualRes = await submitPOST(
      new NextRequest("http://localhost:3000/api/attempts/att-1/submit", {
        method: "POST",
        body: JSON.stringify({ auto: false }),
      }),
      { params: Promise.resolve({ attemptId: "att-1" }) }
    );
    expect(lateManualRes.status).toBe(410);
    const json = await lateManualRes.json();
    expect(json.resultReleased).toBe(true);
    expect(json.result.obtainedMarks).toBe(10);
    expect(json.result.questionScores).toBeUndefined();
    expect(JSON.stringify(json)).not.toContain("correctOptionId");
  });

  it("filters PUT /responses 410 auto-submit payload for AFTER_SCHEDULE_END and allowAnswerReview=false", async () => {
    mocks.prisma.examAttempt.findUnique.mockResolvedValue({
      id: "att-1",
      userId: candidateUser.id,
      status: AttemptStatus.IN_PROGRESS,
      activeSessionId: candidateUser.sessionId,
      expiresAt: new Date(Date.now() - 5000),
      schedule: {
        endTime: new Date(Date.now() + 60 * 60_000),
        exam: {
          resultRelease: "AFTER_SCHEDULE_END",
          allowAnswerReview: false,
          examQuestions: [],
        },
      },
    });
    mocks.finalizeAttemptAndEvaluate.mockResolvedValue({
      alreadySubmitted: false,
      status: AttemptStatus.AUTO_SUBMITTED,
      result: fullResultFixture,
    });

    const withheldRes = await responsesPUT(
      new NextRequest("http://localhost:3000/api/attempts/att-1/responses", {
        method: "PUT",
        body: JSON.stringify({ questionId: "q-1", selectedOptionId: "b", clientSeq: 1 }),
      }),
      { params: Promise.resolve({ attemptId: "att-1" }) }
    );
    expect(withheldRes.status).toBe(410);
    const withheldJson = await withheldRes.json();
    expect(withheldJson.resultReleased).toBe(false);
    expect(withheldJson.result).toBeNull();

    // Now test IMMEDIATE + allowAnswerReview=false
    mocks.prisma.examAttempt.findUnique.mockResolvedValue({
      id: "att-1",
      userId: candidateUser.id,
      status: AttemptStatus.IN_PROGRESS,
      activeSessionId: candidateUser.sessionId,
      expiresAt: new Date(Date.now() - 5000),
      schedule: {
        endTime: new Date(Date.now() + 60 * 60_000),
        exam: {
          resultRelease: "IMMEDIATE",
          allowAnswerReview: false,
          examQuestions: [],
        },
      },
    });
    const immediateNoReviewRes = await responsesPUT(
      new NextRequest("http://localhost:3000/api/attempts/att-1/responses", {
        method: "PUT",
        body: JSON.stringify({ questionId: "q-1", selectedOptionId: "b", clientSeq: 2 }),
      }),
      { params: Promise.resolve({ attemptId: "att-1" }) }
    );
    expect(immediateNoReviewRes.status).toBe(410);
    const noReviewJson = await immediateNoReviewRes.json();
    expect(noReviewJson.resultReleased).toBe(true);
    expect(noReviewJson.result.obtainedMarks).toBe(10);
    expect(noReviewJson.result.questionScores).toBeUndefined();
  });

  it("strips questionScores on GET /attempts/[attemptId] for candidates when allowAnswerReview=false and keeps staff access", async () => {
    const attemptFixture = {
      id: "att-1",
      scheduleId: "sched-1",
      userId: candidateUser.id,
      attemptNumber: 1,
      status: AttemptStatus.EVALUATED,
      isAutoSubmitted: false,
      startedAt: new Date("2026-12-01T10:00:00.000Z"),
      expiresAt: new Date("2026-12-01T10:30:00.000Z"),
      submittedAt: new Date("2026-12-01T10:15:00.000Z"),
      lastViewedQuestionIndex: 0,
      activeSessionId: candidateUser.sessionId,
      responses: [{ questionId: "q-1", selectedOptionId: "b", markedForReview: false, clientSeq: 1, updatedAt: new Date() }],
      result: fullResultFixture,
      schedule: {
        id: "sched-1",
        title: "Midterm",
        endTime: new Date(Date.now() + 60_000),
        exam: {
          id: "exam-1",
          createdById: examinerUser.id,
          title: "CS-101",
          subject: "CS",
          instructions: "Read",
          durationMinutes: 30,
          totalMarks: 10,
          negativeMarkingEnabled: false,
          negativeMarkingMode: "OFF",
          uniformNegativeMarks: 0,
          shuffleQuestions: false,
          shuffleOptions: false,
          requireFullscreen: false,
          resultRelease: "IMMEDIATE",
          allowAnswerReview: false,
          examQuestions: [
            {
              questionId: "q-1",
              orderIndex: 0,
              statementSnapshot: null,
              optionsSnapshot: null,
              marksOverride: null,
              negativeMarksOverride: null,
              question: {
                id: "q-1",
                statement: "2+2?",
                type: "MCQ",
                options: [
                  { id: "a", text: "3" },
                  { id: "b", text: "4" },
                ],
                difficulty: "EASY",
                marks: 10,
                negativeMarks: 0,
                category: { name: "Math", subject: "CS", topic: "Basics" },
              },
            },
          ],
        },
      },
    };
    mocks.prisma.examAttempt.findUnique.mockResolvedValue(attemptFixture);

    const candRes = await attemptGET(
      new NextRequest("http://localhost:3000/api/attempts/att-1"),
      { params: Promise.resolve({ attemptId: "att-1" }) }
    );
    expect(candRes.status).toBe(200);
    const candJson = await candRes.json();
    expect(candJson.attempt.result.obtainedMarks).toBe(10);
    expect(candJson.attempt.result.questionScores).toBeUndefined();
    expect(JSON.stringify(candJson)).not.toContain("correctOption");

    // Owning examiner still gets full breakdown
    mocks.requireApiUser.mockResolvedValueOnce({
      user: examinerUser,
      errorResponse: null,
    });
    const exRes = await attemptGET(
      new NextRequest("http://localhost:3000/api/attempts/att-1"),
      { params: Promise.resolve({ attemptId: "att-1" }) }
    );
    expect(exRes.status).toBe(200);
    const exJson = await exRes.json();
    expect(exJson.attempt.result.questionScores).toHaveLength(1);
  });

  it("enforces resultRelease & allowAnswerReview on GET /schedules/[id]", async () => {
    mocks.prisma.examSchedule.findUnique.mockResolvedValue({
      id: "sched-1",
      title: "Midterm",
      startTime: new Date(Date.now() - 60_000),
      endTime: new Date(Date.now() + 60_000),
      status: ScheduleStatus.ONGOING,
      createdById: examinerUser.id,
      exam: {
        id: "exam-1",
        createdById: examinerUser.id,
        title: "CS-101",
        description: null,
        subject: "CS",
        instructions: "Read",
        durationMinutes: 30,
        totalMarks: 10,
        passMarks: 5,
        passingPercentage: null,
        negativeMarkingEnabled: false,
        negativeMarkingMode: "OFF",
        uniformNegativeMarks: 0,
        resultRelease: "IMMEDIATE",
        allowAnswerReview: false,
        requireFullscreen: false,
        _count: { examQuestions: 1 },
      },
      eligibleCandidates: [{ maxAttempts: 1 }],
      attempts: [
        {
          id: "att-1",
          attemptNumber: 1,
          status: AttemptStatus.EVALUATED,
          startedAt: new Date(),
          expiresAt: new Date(),
          submittedAt: new Date(),
          result: fullResultFixture,
        },
      ],
    });

    const res = await scheduleGET(
      new NextRequest("http://localhost:3000/api/schedules/sched-1"),
      { params: Promise.resolve({ id: "sched-1" }) }
    );
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.schedule.attempts[0].result.obtainedMarks).toBe(10);
    expect(json.schedule.attempts[0].result.questionScores).toBeUndefined();
    expect(JSON.stringify(json)).not.toContain("correctOptionId");
  });

  it("enforces AFTER_SCHEDULE_END (403) and strips questionScores when allowAnswerReview=false on GET /results/[attemptId]", async () => {
    const baseAttempt = {
      id: "att-1",
      userId: candidateUser.id,
      attemptNumber: 1,
      status: AttemptStatus.EVALUATED,
      isAutoSubmitted: false,
      startedAt: new Date(),
      submittedAt: new Date(),
      isFlagged: false,
      flagStatus: "PENDING",
      flagReviewNote: null,
      user: { id: candidateUser.id, name: candidateUser.name, email: candidateUser.email },
      responses: [{ questionId: "q-1", selectedOptionId: "b" }],
      result: fullResultFixture,
      activityLogs: [],
      schedule: {
        id: "sched-1",
        title: "Midterm",
        endTime: new Date(Date.now() + 60 * 60_000),
        exam: {
          id: "exam-1",
          createdById: examinerUser.id,
          title: "CS-101",
          subject: "CS",
          durationMinutes: 30,
          passMarks: 5,
          negativeMarkingEnabled: false,
          resultRelease: "AFTER_SCHEDULE_END",
          allowAnswerReview: false,
          examQuestions: [
            {
              questionId: "q-1",
              statementSnapshot: null,
              optionsSnapshot: null,
              marksOverride: null,
              negativeMarksOverride: null,
              correctOptionSnapshot: "b",
              question: {
                id: "q-1",
                statement: "2+2?",
                type: "MCQ",
                options: [
                  { id: "a", text: "3" },
                  { id: "b", text: "4" },
                ],
                correctOptionId: "b",
                marks: 10,
                negativeMarks: 0,
                category: { name: "Math" },
              },
            },
          ],
        },
      },
    };

    // Before endTime with AFTER_SCHEDULE_END -> 403
    mocks.prisma.examAttempt.findUnique.mockResolvedValue(baseAttempt);
    const blockedRes = await resultGET(
      new NextRequest("http://localhost:3000/api/results/att-1"),
      { params: Promise.resolve({ attemptId: "att-1" }) }
    );
    expect(blockedRes.status).toBe(403);

    // After endTime with allowAnswerReview=false -> summary scorecard with zero answer keys
    mocks.prisma.examAttempt.findUnique.mockResolvedValue({
      ...baseAttempt,
      schedule: {
        ...baseAttempt.schedule,
        endTime: new Date(Date.now() - 1000),
      },
    });
    const noReviewRes = await resultGET(
      new NextRequest("http://localhost:3000/api/results/att-1"),
      { params: Promise.resolve({ attemptId: "att-1" }) }
    );
    expect(noReviewRes.status).toBe(200);
    const noReviewJson = await noReviewRes.json();
    expect(noReviewJson.scorecard.result.obtainedMarks).toBe(10);
    expect(noReviewJson.scorecard.breakdown).toEqual([]);
    expect(noReviewJson.scorecard.result.questionScores).toBeUndefined();
    expect(JSON.stringify(noReviewJson)).not.toContain("correctOption");

    // Examiner still sees breakdown and questionScores
    mocks.requireApiUser.mockResolvedValueOnce({
      user: examinerUser,
      errorResponse: null,
    });
    const staffRes = await resultGET(
      new NextRequest("http://localhost:3000/api/results/att-1"),
      { params: Promise.resolve({ attemptId: "att-1" }) }
    );
    expect(staffRes.status).toBe(200);
    const staffJson = await staffRes.json();
    expect(staffJson.scorecard.breakdown).toHaveLength(1);
    expect(staffJson.scorecard.result.questionScores).toHaveLength(1);
  });
});

describe("Priorities 3 & 4: concurrent attempt start & finalization", () => {
  it("serializes concurrent startOrResumeAttemptInTx calls with FOR UPDATE and prevents exceeding maxAttempts", async () => {
    const attemptsStore: Array<{
      id: string;
      scheduleId: string;
      userId: string;
      attemptNumber: number;
      status: AttemptStatus;
      startedAt: Date;
      expiresAt: Date;
      activeSessionId: string | null;
    }> = [];

    let lockChain = Promise.resolve();
    const acquireRowLock = async () => {
      let release!: () => void;
      const prev = lockChain;
      lockChain = new Promise<void>((resolve) => {
        release = resolve;
      });
      await prev;
      return release;
    };

    const runInSerializedTx = async (sessionId: string) => {
      const release = await acquireRowLock();
      try {
        const fakeTx = {
          examSchedule: {
            findUnique: vi.fn().mockResolvedValue({
              id: "sched-1",
              startTime: new Date(Date.now() - 60_000),
              endTime: new Date(Date.now() + 60 * 60_000),
              status: ScheduleStatus.ONGOING,
              exam: {
                status: ExamStatus.PUBLISHED,
                durationMinutes: 30,
              },
            }),
          },
          $queryRaw: vi
            .fn()
            .mockResolvedValue([{ id: "elig-1", maxAttempts: 1 }]),
          examAttempt: {
            findMany: vi.fn().mockImplementation(async () =>
              [...attemptsStore].sort((a, b) => b.attemptNumber - a.attemptNumber)
            ),
            update: vi.fn().mockImplementation(async ({ where, data }) => {
              const target = attemptsStore.find((a) => a.id === where.id);
              if (target && data.activeSessionId) {
                target.activeSessionId = data.activeSessionId;
              }
              return target;
            }),
            create: vi.fn().mockImplementation(async ({ data }) => {
              const duplicate = attemptsStore.find(
                (a) =>
                  a.scheduleId === data.scheduleId &&
                  a.userId === data.userId &&
                  a.attemptNumber === data.attemptNumber
              );
              if (duplicate) {
                throw new Error("Unique constraint failed on (scheduleId, userId, attemptNumber)");
              }
              const created = {
                id: `att-${attemptsStore.length + 1}`,
                scheduleId: data.scheduleId,
                userId: data.userId,
                attemptNumber: data.attemptNumber,
                status: data.status,
                startedAt: data.startedAt,
                expiresAt: data.expiresAt,
                activeSessionId: data.activeSessionId,
              };
              attemptsStore.push(created);
              return created;
            }),
          },
          activityLog: {
            create: vi.fn().mockResolvedValue({ id: "log-1" }),
          },
        };

        const outcome = await startOrResumeAttemptInTx(
          fakeTx as unknown as Parameters<typeof startOrResumeAttemptInTx>[0],
          {
            scheduleId: "sched-1",
            userId: "cand-1",
            sessionId,
          }
        );
        expect(fakeTx.$queryRaw).toHaveBeenCalledTimes(1);
        return outcome;
      } finally {
        release();
      }
    };

    const [first, second] = await Promise.all([
      runInSerializedTx("sess-A"),
      runInSerializedTx("sess-B"),
    ]);

    expect(attemptsStore).toHaveLength(1);
    expect(attemptsStore[0].attemptNumber).toBe(1);
    expect("attempt" in first && first.status).toBe(201);
    expect("attempt" in second && second.status).toBe(200);
    expect("attempt" in second && second.resumed).toBe(true);
    expect(
      Boolean(
        "attempt" in first &&
          first.attempt &&
          "attempt" in second &&
          second.attempt &&
          first.attempt.id === second.attempt.id
      )
    ).toBe(true);

    // Once finalized, another start call respects maxAttempts=1 and rejects with 409
    attemptsStore[0].status = AttemptStatus.EVALUATED;
    const third = await runInSerializedTx("sess-C");
    expect("error" in third && third.status).toBe(409);
    expect(attemptsStore).toHaveLength(1);
  });

  it("returns current persisted status and existing Result when another transaction finalized first", async () => {
    const fakeTx = {
      examAttempt: {
        findUnique: vi
          .fn()
          // Initial read before updateMany sees stale IN_PROGRESS
          .mockResolvedValueOnce({
            id: "att-1",
            userId: "cand-1",
            scheduleId: "sched-1",
            status: AttemptStatus.IN_PROGRESS,
            isAutoSubmitted: false,
            expiresAt: new Date(Date.now() + 60_000),
            schedule: { title: "Midterm", exam: { examQuestions: [] } },
            responses: [],
            result: null,
          })
          // Re-read after claimed.count === 0 returns persisted finalized state
          .mockResolvedValueOnce({
            status: AttemptStatus.EVALUATED,
            isAutoSubmitted: true,
            result: fullResultFixture,
          }),
        updateMany: vi.fn().mockResolvedValue({ count: 0 }),
      },
    };

    const outcome = await finalizeAttemptInTx(
      fakeTx as unknown as Parameters<typeof finalizeAttemptInTx>[0],
      "att-1",
      "SUBMITTED"
    );

    expect(outcome).not.toBeNull();
    expect(outcome?.alreadySubmitted).toBe(true);
    expect(outcome?.status).toBe(AttemptStatus.AUTO_SUBMITTED);
    expect(outcome?.result).toEqual(fullResultFixture);
  });
});

describe("Priority 5: SWEEP_SECRET enforcement", () => {
  const originalSweepSecret = process.env.SWEEP_SECRET;

  afterEach(() => {
    if (originalSweepSecret === undefined) {
      delete process.env.SWEEP_SECRET;
    } else {
      process.env.SWEEP_SECRET = originalSweepSecret;
    }
    vi.restoreAllMocks();
  });

  it("fails cleanly with 500 when SWEEP_SECRET is missing without logging any secret", async () => {
    delete process.env.SWEEP_SECRET;
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const res = await sweepPOST(
      new NextRequest("http://localhost:3000/api/internal/sweep", {
        method: "POST",
        headers: { "x-sweep-secret": "oes-dev-sweep-secret-2026" },
      })
    );

    expect(res.status).toBe(500);
    const json = await res.json();
    expect(json.error).toBe("Internal sweep failed");
    expect(JSON.stringify(json)).not.toContain("oes-dev-sweep-secret");
    expect(errorSpy).toHaveBeenCalled();
    expect(JSON.stringify(errorSpy.mock.calls)).not.toContain("oes-dev-sweep-secret");
  });

  it("rejects mismatched SWEEP_SECRET with 401 and succeeds with configured secret", async () => {
    process.env.SWEEP_SECRET = "configured-sweep-secret-32-chars-ok";
    mocks.prisma.examAttempt.findMany.mockResolvedValue([]);
    mocks.prisma.examSchedule.findMany.mockResolvedValue([]);

    const badRes = await sweepPOST(
      new NextRequest("http://localhost:3000/api/internal/sweep", {
        method: "POST",
        headers: { "x-sweep-secret": "wrong-secret" },
      })
    );
    expect(badRes.status).toBe(401);

    const okRes = await sweepPOST(
      new NextRequest("http://localhost:3000/api/internal/sweep", {
        method: "POST",
        headers: { "x-sweep-secret": "configured-sweep-secret-32-chars-ok" },
      })
    );
    expect(okRes.status).toBe(200);
  });
});
