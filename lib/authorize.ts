import type { Role } from "@prisma/client";

export type PolicyAction =
  | "USER_MANAGE"
  | "POLICY_MANAGE"
  | "AUDIT_VIEW"
  | "PLATFORM_STATS"
  | "QUESTION_CREATE"
  | "QUESTION_READ"
  | "QUESTION_WRITE"
  | "EXAM_CREATE"
  | "EXAM_READ"
  | "EXAM_WRITE"
  | "SCHEDULE_MANAGE"
  | "REPORT_VIEW"
  | "FLAG_REVIEW"
  | "LIVE_MONITOR"
  | "ATTEMPT_START"
  | "ATTEMPT_WRITE"
  | "ATTEMPT_READ"
  | "RESULT_VIEW";

export interface PolicyActor {
  id: string;
  role: Role;
  isActive?: boolean;
}

export interface PolicyResource {
  ownerId?: string;
  candidateId?: string;
  isEligible?: boolean;
}

/**
 * Central RBAC + object-level authorization matrix (Architecture Section 9.2, SRS 2.2).
 */
export function authorize(
  user: PolicyActor,
  action: PolicyAction,
  resource: PolicyResource = {}
): boolean {
  if (user.isActive === false) return false;

  switch (action) {
    case "USER_MANAGE":
    case "POLICY_MANAGE":
    case "AUDIT_VIEW":
    case "PLATFORM_STATS":
      return user.role === "ADMIN";

    case "QUESTION_CREATE":
    case "EXAM_CREATE":
      return user.role === "ADMIN" || user.role === "EXAMINER";

    case "QUESTION_READ":
    case "QUESTION_WRITE":
    case "EXAM_READ":
    case "EXAM_WRITE":
    case "SCHEDULE_MANAGE":
    case "REPORT_VIEW":
    case "FLAG_REVIEW":
    case "LIVE_MONITOR":
      if (user.role === "ADMIN") return true;
      if (user.role === "EXAMINER") {
        return resource.ownerId === undefined || resource.ownerId === user.id;
      }
      return false;

    case "ATTEMPT_START":
      return user.role === "CANDIDATE" && resource.isEligible !== false;

    case "ATTEMPT_WRITE":
      return (
        user.role === "CANDIDATE" &&
        (resource.candidateId === undefined || resource.candidateId === user.id)
      );

    case "ATTEMPT_READ":
    case "RESULT_VIEW":
      if (user.role === "ADMIN") return true;
      if (user.role === "EXAMINER") {
        return resource.ownerId !== undefined && resource.ownerId === user.id;
      }
      if (user.role === "CANDIDATE") {
        return resource.candidateId !== undefined && resource.candidateId === user.id;
      }
      return false;

    default:
      return false;
  }
}
