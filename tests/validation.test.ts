import { describe, expect, it } from "vitest";
import {
  questionSchema,
  scheduleSchema,
  malpracticeEventSchema,
  registerSchema,
} from "@/lib/validation";
import { parseCandidateEmailsCsv } from "@/lib/reminders";

describe("validation schemas & CSV parser", () => {
  it("rejects duplicate options and negativeMarks > marks (FR-QB-03, FR-QB-04)", () => {
    const dupOpts = questionSchema.safeParse({
      categoryId: "cat1",
      statement: "What is 2 + 2?",
      type: "MCQ",
      options: [
        { id: "a", text: "4" },
        { id: "b", text: " 4 " },
      ],
      correctOptionId: "a",
      difficulty: "EASY",
      marks: 2,
      negativeMarks: 0.5,
    });
    expect(dupOpts.success).toBe(false);

    const negTooHigh = questionSchema.safeParse({
      categoryId: "cat1",
      statement: "What is 2 + 2?",
      type: "MCQ",
      options: [
        { id: "a", text: "3" },
        { id: "b", text: "4" },
      ],
      correctOptionId: "b",
      difficulty: "EASY",
      marks: 2,
      negativeMarks: 3,
    });
    expect(negTooHigh.success).toBe(false);
  });

  it("enforces True/False options to be True and False", () => {
    const bad = questionSchema.safeParse({
      categoryId: "cat1",
      statement: "HTTP is stateless.",
      type: "TRUE_FALSE",
      options: [
        { id: "true", text: "Yes" },
        { id: "false", text: "No" },
      ],
      correctOptionId: "true",
      difficulty: "EASY",
      marks: 1,
      negativeMarks: 0,
    });
    expect(bad.success).toBe(false);
  });

  it("rejects schedules where endTime is not after startTime", () => {
    const parsed = scheduleSchema.safeParse({
      examId: "exam1",
      title: "Midterm Window",
      startTime: "2026-12-01T10:00:00.000Z",
      endTime: "2026-12-01T09:00:00.000Z",
      candidateIds: ["u1"],
    });
    expect(parsed.success).toBe(false);
  });

  it("enforces letter + number password policy on registration (FR-AUTH-03)", () => {
    const ok = registerSchema.safeParse({
      name: "Alice Student",
      email: "  Alice@OES.EDU ",
      password: "Password123",
    });
    expect(ok.success).toBe(true);
    if (ok.success) {
      expect(ok.data.email).toBe("alice@oes.edu");
    }

    expect(
      registerSchema.safeParse({
        name: "Alice",
        email: "alice@oes.edu",
        password: "onlyletters",
      }).success
    ).toBe(false);

    expect(
      registerSchema.safeParse({
        name: "Alice",
        email: "alice@oes.edu",
        password: "12345678",
      }).success
    ).toBe(false);
  });

  it("validates malpractice events and CSV candidate email uploads", () => {
    expect(
      malpracticeEventSchema.safeParse({ eventType: "RIGHT_CLICK" }).success
    ).toBe(true);
    expect(
      malpracticeEventSchema.safeParse({ eventType: "UNKNOWN_EVENT" }).success
    ).toBe(false);

    const csv = parseCandidateEmailsCsv("name,email\nAlice,Alice@oes.edu\nBob,bob@oes.edu");
    expect(csv.error).toBeNull();
    expect(csv.emails).toEqual(["alice@oes.edu", "bob@oes.edu"]);
  });
});
