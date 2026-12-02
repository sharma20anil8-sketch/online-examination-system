export interface EvaluatableQuestion {
  questionId: string;
  marks: number;
  negativeMarks: number;
  correctOptionId: string;
}

export interface EvaluatableResponse {
  questionId: string;
  selectedOptionId: string | null;
}

export type NegativeMarkingMode = "OFF" | "PER_QUESTION" | "UNIFORM";

export interface QuestionScoreDetail {
  questionId: string;
  selectedOptionId: string | null;
  correctOptionId: string;
  isCorrect: boolean;
  awardedMarks: number;
}

export interface EvaluationSummary {
  totalMarks: number;
  obtainedMarks: number;
  percentage: number;
  correctCount: number;
  incorrectCount: number;
  unansweredCount: number;
  passed: boolean | null;
  questionScores: QuestionScoreDetail[];
}

function roundScore(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * Deterministic Fisher-Yates shuffle seeded from a string (e.g., attemptId)
 * so question/option order stays stable across page refreshes (FR-EX-02).
 */
export function deterministicShuffle<T>(items: readonly T[], seed: string): T[] {
  const result = [...items];
  let h = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const nextRand = () => {
    h += 0x6d2b79f5;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = Math.floor(nextRand() * (i + 1));
    const tmp = result[i];
    result[i] = result[j];
    result[j] = tmp;
  }
  return result;
}

/**
 * Computes the server-enforced attempt deadline as the minimum of
 * (startedAt + durationMinutes) and the schedule's endTime (BR-03).
 */
export function calculateAttemptExpiry(
  startedAt: Date,
  durationMinutes: number,
  scheduleEndTime: Date
): Date {
  const durationDeadline = new Date(startedAt.getTime() + durationMinutes * 60 * 1000);
  return durationDeadline.getTime() < scheduleEndTime.getTime()
    ? durationDeadline
    : new Date(scheduleEndTime.getTime());
}

/**
 * Returns remaining whole seconds until expiry (clamped to >= 0).
 */
export function getRemainingSeconds(expiresAt: Date, now: Date = new Date()): number {
  const diffMs = expiresAt.getTime() - now.getTime();
  if (diffMs <= 0) return 0;
  return Math.ceil(diffMs / 1000);
}

/**
 * Computes remaining whole seconds from a deadline timestamp and current wall clock,
 * with an optional server clock offset (`serverNowMs - clientNowMs`) so background tab
 * throttling cannot cause timer drift.
 */
export function calculateRemainingFromExpiresAt(
  expiresAt: Date | string,
  nowMs: number = Date.now(),
  serverClockOffsetMs: number = 0
): number {
  const expiryMs =
    typeof expiresAt === "string" ? Date.parse(expiresAt) : expiresAt.getTime();
  if (!Number.isFinite(expiryMs)) return 0;
  const diffMs = expiryMs - (nowMs + serverClockOffsetMs);
  if (diffMs <= 0) return 0;
  return Math.ceil(diffMs / 1000);
}

export type ResultReleasePolicy = "IMMEDIATE" | "AFTER_SCHEDULE_END";

/**
 * Returns whether a candidate is allowed to view their evaluated result
 * under the exam's resultRelease policy.
 */
export function isResultReleasedToCandidate(
  resultRelease: ResultReleasePolicy | string,
  scheduleEndTime: Date | string,
  now: Date = new Date()
): boolean {
  if (resultRelease === "IMMEDIATE") return true;
  const endMs =
    typeof scheduleEndTime === "string"
      ? Date.parse(scheduleEndTime)
      : scheduleEndTime.getTime();
  return Number.isFinite(endMs) && now.getTime() >= endMs;
}

/**
 * Filters a persisted Result payload for candidate responses so neither scores
 * nor answer keys (`questionScores[].correctOptionId`) leak before release or
 * when `allowAnswerReview` is disabled.
 */
export function sanitizeResultForCandidate<T extends { questionScores?: unknown }>(
  result: T | null | undefined,
  options: {
    resultRelease: ResultReleasePolicy | string;
    scheduleEndTime: Date | string;
    allowAnswerReview: boolean;
    now?: Date;
  }
): (Omit<T, "questionScores"> & { questionScores?: T["questionScores"] }) | null {
  if (!result) return null;
  if (
    !isResultReleasedToCandidate(
      options.resultRelease,
      options.scheduleEndTime,
      options.now
    )
  ) {
    return null;
  }
  if (!options.allowAnswerReview) {
    const { questionScores: _omitted, ...summaryOnly } = result;
    void _omitted;
    return summaryOnly;
  }
  return result;
}

/**
 * Evaluates objective responses (MCQ / True-False) deterministically (FR-EV-01..06, BR-07, BR-08).
 */
export function evaluateAttemptResponses(params: {
  questions: EvaluatableQuestion[];
  responses: EvaluatableResponse[];
  negativeMarkingEnabled: boolean;
  negativeMarkingMode?: NegativeMarkingMode;
  uniformNegativeMarks?: number;
  allowNegativeTotal?: boolean;
  totalMarks: number;
  passMarks: number | null;
  passingPercentage?: number | null;
}): EvaluationSummary {
  const responseMap = new Map<string, string | null>();
  for (const r of params.responses) {
    responseMap.set(r.questionId, r.selectedOptionId);
  }

  const mode: NegativeMarkingMode = !params.negativeMarkingEnabled
    ? "OFF"
    : params.negativeMarkingMode ?? "PER_QUESTION";

  let rawObtained = 0;
  let correctCount = 0;
  let incorrectCount = 0;
  let unansweredCount = 0;
  const questionScores: QuestionScoreDetail[] = [];

  for (const q of params.questions) {
    const selected = responseMap.get(q.questionId) ?? null;
    if (!selected) {
      unansweredCount += 1;
      questionScores.push({
        questionId: q.questionId,
        selectedOptionId: null,
        correctOptionId: q.correctOptionId,
        isCorrect: false,
        awardedMarks: 0,
      });
      continue;
    }

    if (selected === q.correctOptionId) {
      correctCount += 1;
      rawObtained += q.marks;
      questionScores.push({
        questionId: q.questionId,
        selectedOptionId: selected,
        correctOptionId: q.correctOptionId,
        isCorrect: true,
        awardedMarks: roundScore(q.marks),
      });
    } else {
      incorrectCount += 1;
      const deduction =
        mode === "OFF"
          ? 0
          : mode === "UNIFORM"
            ? params.uniformNegativeMarks ?? 0
            : q.negativeMarks;
      const awarded = deduction > 0 ? -roundScore(deduction) : 0;
      rawObtained += awarded;
      questionScores.push({
        questionId: q.questionId,
        selectedOptionId: selected,
        correctOptionId: q.correctOptionId,
        isCorrect: false,
        awardedMarks: awarded,
      });
    }
  }

  const floored =
    params.allowNegativeTotal === true ? rawObtained : Math.max(0, rawObtained);
  const obtainedMarks = roundScore(floored);
  const totalMarks = roundScore(params.totalMarks);
  const percentage =
    totalMarks > 0 ? roundScore((obtainedMarks / totalMarks) * 100) : 0;

  let passed: boolean | null = null;
  if (params.passMarks !== null) {
    passed = obtainedMarks >= params.passMarks;
  } else if (
    params.passingPercentage !== undefined &&
    params.passingPercentage !== null
  ) {
    passed = percentage >= params.passingPercentage;
  }

  return {
    totalMarks,
    obtainedMarks,
    percentage,
    correctCount,
    incorrectCount,
    unansweredCount,
    passed,
    questionScores,
  };
}

export interface PublishValidationInput {
  title: string;
  instructions: string;
  durationMinutes: number;
  totalMarks: number;
  passMarks: number | null;
  passingPercentage?: number | null;
  questions: Array<{
    questionId: string;
    marks: number;
    negativeMarks: number;
    optionIds: string[];
    correctOptionId: string;
  }>;
}

/**
 * Validates an exam configuration before publishing (FR-EX-06).
 * Returns all validation failures in one array.
 */
export function validateExamForPublish(exam: PublishValidationInput): string[] {
  const errors: string[] = [];

  if (!exam.title.trim() || exam.title.trim().length < 3) {
    errors.push("Exam title must be at least 3 characters.");
  }
  if (!exam.instructions.trim()) {
    errors.push("Exam instructions must not be empty.");
  }
  if (!Number.isFinite(exam.durationMinutes) || exam.durationMinutes < 1) {
    errors.push("Exam duration must be at least 1 minute.");
  }
  if (exam.questions.length === 0) {
    errors.push("Exam must include at least one question before publishing.");
  }
  if (!Number.isFinite(exam.totalMarks) || exam.totalMarks <= 0) {
    errors.push("Total marks must be positive.");
  }

  const seenQuestions = new Set<string>();
  let computedTotal = 0;

  for (const q of exam.questions) {
    if (seenQuestions.has(q.questionId)) {
      errors.push("Exam contains duplicate questions.");
    }
    seenQuestions.add(q.questionId);

    if (!Number.isFinite(q.marks) || q.marks <= 0) {
      errors.push("Every exam question must have positive marks.");
    }
    if (!Number.isFinite(q.negativeMarks) || q.negativeMarks < 0) {
      errors.push("Negative marks cannot be less than 0.");
    }
    if (!q.optionIds.includes(q.correctOptionId)) {
      errors.push("A selected question does not have a valid correct option.");
    }
    computedTotal += q.marks;
  }

  if (
    exam.questions.length > 0 &&
    Math.abs(roundScore(computedTotal) - roundScore(exam.totalMarks)) > 0.01
  ) {
    errors.push(
      `Configured total marks (${exam.totalMarks}) must match the sum of question marks (${roundScore(computedTotal)}).`
    );
  }

  if (exam.passMarks !== null) {
    if (exam.passMarks < 0 || exam.passMarks > exam.totalMarks) {
      errors.push("Pass marks must be between 0 and total marks.");
    }
  }

  if (
    exam.passingPercentage !== undefined &&
    exam.passingPercentage !== null &&
    (exam.passingPercentage < 0 || exam.passingPercentage > 100)
  ) {
    errors.push("Passing percentage must be between 0 and 100.");
  }

  return errors;
}
