import { describe, expect, it } from "vitest";
import { authorize } from "@/lib/authorize";

const admin = { id: "admin-1", role: "ADMIN" as const, isActive: true };
const examinerA = { id: "ex-a", role: "EXAMINER" as const, isActive: true };
const examinerB = { id: "ex-b", role: "EXAMINER" as const, isActive: true };
const candidateA = { id: "cand-a", role: "CANDIDATE" as const, isActive: true };
const inactiveAdmin = { id: "admin-2", role: "ADMIN" as const, isActive: false };

describe("centralized authorize() matrix (SRS 2.2 & Architecture 9.2)", () => {
  it("denies all actions for inactive users", () => {
    expect(authorize(inactiveAdmin, "USER_MANAGE")).toBe(false);
    expect(authorize(inactiveAdmin, "PLATFORM_STATS")).toBe(false);
  });

  it("restricts admin-only actions to ADMIN", () => {
    for (const action of [
      "USER_MANAGE",
      "POLICY_MANAGE",
      "AUDIT_VIEW",
      "PLATFORM_STATS",
    ] as const) {
      expect(authorize(admin, action)).toBe(true);
      expect(authorize(examinerA, action)).toBe(false);
      expect(authorize(candidateA, action)).toBe(false);
    }
  });

  it("enforces BR-10 ownership for EXAMINER on questions, exams, schedules, reports, and flags", () => {
    for (const action of [
      "QUESTION_READ",
      "QUESTION_WRITE",
      "EXAM_READ",
      "EXAM_WRITE",
      "SCHEDULE_MANAGE",
      "REPORT_VIEW",
      "FLAG_REVIEW",
    ] as const) {
      expect(authorize(admin, action, { ownerId: examinerA.id })).toBe(true);
      expect(authorize(examinerA, action, { ownerId: examinerA.id })).toBe(true);
      expect(authorize(examinerB, action, { ownerId: examinerA.id })).toBe(false);
      expect(authorize(candidateA, action, { ownerId: examinerA.id })).toBe(false);
    }
  });

  it("enforces attempt and result access boundaries", () => {
    expect(authorize(candidateA, "ATTEMPT_START", { isEligible: true })).toBe(true);
    expect(authorize(candidateA, "ATTEMPT_START", { isEligible: false })).toBe(false);
    expect(authorize(examinerA, "ATTEMPT_START", { isEligible: true })).toBe(false);

    expect(
      authorize(candidateA, "ATTEMPT_WRITE", { candidateId: candidateA.id })
    ).toBe(true);
    expect(
      authorize(candidateA, "ATTEMPT_WRITE", { candidateId: "cand-other" })
    ).toBe(false);

    expect(
      authorize(candidateA, "RESULT_VIEW", {
        candidateId: candidateA.id,
        ownerId: examinerA.id,
      })
    ).toBe(true);
    expect(
      authorize(candidateA, "RESULT_VIEW", {
        candidateId: "cand-other",
        ownerId: examinerA.id,
      })
    ).toBe(false);
    expect(
      authorize(examinerA, "RESULT_VIEW", {
        candidateId: candidateA.id,
        ownerId: examinerA.id,
      })
    ).toBe(true);
    expect(
      authorize(examinerB, "RESULT_VIEW", {
        candidateId: candidateA.id,
        ownerId: examinerA.id,
      })
    ).toBe(false);
    expect(
      authorize(admin, "RESULT_VIEW", {
        candidateId: candidateA.id,
        ownerId: examinerA.id,
      })
    ).toBe(true);
  });
});
