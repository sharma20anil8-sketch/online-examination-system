import { describe, expect, it } from "vitest";
import {
  calculateAttemptExpiry,
  calculateRemainingFromExpiresAt,
  deterministicShuffle,
  evaluateAttemptResponses,
  getRemainingSeconds,
  isResultReleasedToCandidate,
  sanitizeResultForCandidate,
  validateExamForPublish,
} from "@/lib/evaluation";

describe("calculateAttemptExpiry & getRemainingSeconds", () => {
  it("caps attempt expiry at schedule endTime when duration exceeds window", () => {
    const startedAt = new Date("2026-11-29T10:00:00.000Z");
    const scheduleEnd = new Date("2026-11-29T10:20:00.000Z");
    const expiresAt = calculateAttemptExpiry(startedAt, 60, scheduleEnd);
    expect(expiresAt.toISOString()).toBe(scheduleEnd.toISOString());
  });

  it("uses startedAt + durationMinutes when earlier than schedule endTime", () => {
    const startedAt = new Date("2026-11-29T10:00:00.000Z");
    const scheduleEnd = new Date("2026-11-29T12:00:00.000Z");
    const expiresAt = calculateAttemptExpiry(startedAt, 45, scheduleEnd);
    expect(expiresAt.toISOString()).toBe("2026-11-29T10:45:00.000Z");
  });

  it("computes remaining seconds and clamps expired attempts to 0", () => {
    const expiresAt = new Date("2026-11-29T10:30:00.000Z");
    expect(getRemainingSeconds(expiresAt, new Date("2026-11-29T10:29:15.000Z"))).toBe(45);
    expect(getRemainingSeconds(expiresAt, new Date("2026-11-29T10:30:05.000Z"))).toBe(0);
  });

  it("calculates wall-clock remaining seconds from expiresAt without tick drift", () => {
    const expiresAt = "2026-11-29T10:30:00.000Z";
    const t0 = Date.parse("2026-11-29T10:25:00.000Z");
    const tAfterThrottledGap = Date.parse("2026-11-29T10:28:12.500Z");

    expect(calculateRemainingFromExpiresAt(expiresAt, t0)).toBe(300);
    // Elapsed wall-clock time is reflected directly even if 192.5s passed since last tick
    expect(calculateRemainingFromExpiresAt(expiresAt, tAfterThrottledGap)).toBe(108);
    // Applies server clock offset (server 5s ahead of client -> 5s less remaining)
    expect(calculateRemainingFromExpiresAt(expiresAt, t0, 5000)).toBe(295);
    expect(calculateRemainingFromExpiresAt(expiresAt, Date.parse(expiresAt) + 1000)).toBe(0);
  });
});

describe("result release & answer-key sanitization", () => {
  const sampleResult = {
    id: "res-1",
    attemptId: "att-1",
    totalMarks: 10,
    obtainedMarks: 8,
    percentage: 80,
    correctCount: 2,
    incorrectCount: 0,
    unansweredCount: 0,
    passed: true,
    questionScores: [
      {
        questionId: "q1",
        selectedOptionId: "b",
        correctOptionId: "b",
        isCorrect: true,
        awardedMarks: 5,
      },
    ],
  };

  it("gates AFTER_SCHEDULE_END results until schedule endTime", () => {
    const endTime = new Date("2026-11-29T12:00:00.000Z");
    expect(
      isResultReleasedToCandidate(
        "AFTER_SCHEDULE_END",
        endTime,
        new Date("2026-11-29T11:59:59.000Z")
      )
    ).toBe(false);
    expect(
      isResultReleasedToCandidate(
        "AFTER_SCHEDULE_END",
        endTime,
        new Date("2026-11-29T12:00:00.000Z")
      )
    ).toBe(true);
    expect(
      sanitizeResultForCandidate(sampleResult, {
        resultRelease: "AFTER_SCHEDULE_END",
        scheduleEndTime: endTime,
        allowAnswerReview: true,
        now: new Date("2026-11-29T11:30:00.000Z"),
      })
    ).toBeNull();
  });

  it("strips questionScores when allowAnswerReview is false while preserving summary marks", () => {
    const sanitized = sanitizeResultForCandidate(sampleResult, {
      resultRelease: "IMMEDIATE",
      scheduleEndTime: new Date("2026-11-29T12:00:00.000Z"),
      allowAnswerReview: false,
      now: new Date("2026-11-29T11:00:00.000Z"),
    });
    expect(sanitized).not.toBeNull();
    expect(sanitized?.obtainedMarks).toBe(8);
    expect(sanitized?.questionScores).toBeUndefined();
    expect(JSON.stringify(sanitized)).not.toContain("correctOptionId");
  });

  it("preserves questionScores after release when allowAnswerReview is true", () => {
    const allowed = sanitizeResultForCandidate(sampleResult, {
      resultRelease: "AFTER_SCHEDULE_END",
      scheduleEndTime: new Date("2026-11-29T12:00:00.000Z"),
      allowAnswerReview: true,
      now: new Date("2026-11-29T12:05:00.000Z"),
    });
    expect(allowed?.questionScores).toHaveLength(1);
  });
});

describe("evaluateAttemptResponses", () => {
  const questions = [
    { questionId: "q1", marks: 4, negativeMarks: 1, correctOptionId: "a" },
    { questionId: "q2", marks: 2, negativeMarks: 0.5, correctOptionId: "true" },
    { questionId: "q3", marks: 4, negativeMarks: 1, correctOptionId: "c" },
    { questionId: "q4", marks: 2, negativeMarks: 0.5, correctOptionId: "b" },
  ];

  it("scores correct, incorrect with negative marking, and unanswered accurately", () => {
    const result = evaluateAttemptResponses({
      questions,
      responses: [
        { questionId: "q1", selectedOptionId: "a" },
        { questionId: "q2", selectedOptionId: "false" },
        { questionId: "q3", selectedOptionId: null },
      ],
      negativeMarkingEnabled: true,
      negativeMarkingMode: "PER_QUESTION",
      totalMarks: 12,
      passMarks: 3,
    });

    expect(result.obtainedMarks).toBe(3.5);
    expect(result.correctCount).toBe(1);
    expect(result.incorrectCount).toBe(1);
    expect(result.unansweredCount).toBe(2);
    expect(result.passed).toBe(true);
  });

  it("floors obtainedMarks at 0 by default (BR-08) and allows negative totals when configured", () => {
    const floored = evaluateAttemptResponses({
      questions: [questions[0], questions[1]],
      responses: [
        { questionId: "q1", selectedOptionId: "b" }, // -1
        { questionId: "q2", selectedOptionId: "false" }, // -0.5
      ],
      negativeMarkingEnabled: true,
      allowNegativeTotal: false,
      totalMarks: 6,
      passMarks: 3,
    });
    expect(floored.obtainedMarks).toBe(0);
    expect(floored.passed).toBe(false);

    const negativeAllowed = evaluateAttemptResponses({
      questions: [questions[0], questions[1]],
      responses: [
        { questionId: "q1", selectedOptionId: "b" },
        { questionId: "q2", selectedOptionId: "false" },
      ],
      negativeMarkingEnabled: true,
      allowNegativeTotal: true,
      totalMarks: 6,
      passMarks: 3,
    });
    expect(negativeAllowed.obtainedMarks).toBe(-1.5);
  });

  it("supports UNIFORM negative marking and OFF mode", () => {
    const uniform = evaluateAttemptResponses({
      questions: [questions[0], questions[1]],
      responses: [
        { questionId: "q1", selectedOptionId: "a" }, // +4
        { questionId: "q2", selectedOptionId: "false" }, // -1.25 uniform
      ],
      negativeMarkingEnabled: true,
      negativeMarkingMode: "UNIFORM",
      uniformNegativeMarks: 1.25,
      totalMarks: 6,
      passMarks: null,
    });
    expect(uniform.obtainedMarks).toBe(2.75);
    expect(uniform.passed).toBeNull();

    const off = evaluateAttemptResponses({
      questions: [questions[0], questions[1]],
      responses: [
        { questionId: "q1", selectedOptionId: "b" },
        { questionId: "q2", selectedOptionId: "false" },
      ],
      negativeMarkingEnabled: true,
      negativeMarkingMode: "OFF",
      totalMarks: 6,
      passMarks: 3,
    });
    expect(off.obtainedMarks).toBe(0);
  });
});

describe("validateExamForPublish & deterministicShuffle", () => {
  it("lists all failures for incomplete exam drafts", () => {
    const errors = validateExamForPublish({
      title: "A",
      instructions: "   ",
      durationMinutes: 0,
      totalMarks: 0,
      passMarks: 12,
      questions: [],
    });
    expect(errors.length).toBeGreaterThanOrEqual(5);
  });

  it("passes valid exam configuration", () => {
    const errors = validateExamForPublish({
      title: "Data Structures Quiz",
      instructions: "Read carefully.",
      durationMinutes: 30,
      totalMarks: 6,
      passMarks: 3,
      questions: [
        {
          questionId: "q1",
          marks: 4,
          negativeMarks: 1,
          optionIds: ["a", "b", "c", "d"],
          correctOptionId: "b",
        },
        {
          questionId: "q2",
          marks: 2,
          negativeMarks: 0,
          optionIds: ["true", "false"],
          correctOptionId: "true",
        },
      ],
    });
    expect(errors).toEqual([]);
  });

  it("deterministically shuffles items by seed", () => {
    const items = ["a", "b", "c", "d", "e", "f"];
    const first = deterministicShuffle(items, "attempt-123");
    const second = deterministicShuffle(items, "attempt-123");
    expect(first).toEqual(second);
    expect(first.sort()).toEqual([...items].sort());
  });
});
