import { z } from "zod";

export const RoleEnum = z.enum(["ADMIN", "EXAMINER", "CANDIDATE"]);
export const QuestionTypeEnum = z.enum(["MCQ", "TRUE_FALSE"]);
export const DifficultyEnum = z.enum(["EASY", "MEDIUM", "HARD"]);
export const ExamStatusEnum = z.enum(["DRAFT", "PUBLISHED", "CANCELLED"]);
export const NegativeMarkingModeEnum = z.enum(["OFF", "PER_QUESTION", "UNIFORM"]);
export const ResultReleaseModeEnum = z.enum(["IMMEDIATE", "AFTER_SCHEDULE_END"]);
export const ScheduleStatusEnum = z.enum([
  "SCHEDULED",
  "ONGOING",
  "COMPLETED",
  "CANCELLED",
]);
export const MalpracticeEventEnum = z.enum([
  "TAB_SWITCH",
  "PAGE_LEAVE",
  "COPY_PASTE",
  "RIGHT_CLICK",
  "FULLSCREEN_EXIT",
  "FULLSCREEN_BLOCKED",
]);
export const FlagReviewStatusEnum = z.enum([
  "PENDING",
  "REVIEWED",
  "DISMISSED",
  "ESCALATED",
]);

export const passwordRule = z
  .string()
  .min(8, "Password must be at least 8 characters")
  .max(128, "Password must be at most 128 characters")
  .refine(
    (val) => /[A-Za-z]/.test(val) && /[0-9]/.test(val),
    "Password must contain at least one letter and one number"
  );

function hasAtMostTwoDecimals(n: number): boolean {
  return Math.abs(Math.round(n * 100) - n * 100) < 1e-6;
}

export const loginSchema = z.object({
  email: z.string().trim().email("Valid email is required").max(254).toLowerCase(),
  password: z.string().min(1, "Password is required"),
});

export const registerSchema = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters").max(100),
  email: z.string().trim().email("Valid email is required").max(254).toLowerCase(),
  password: passwordRule,
});

export const adminCreateUserSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().email().max(254).toLowerCase(),
  password: passwordRule,
  role: RoleEnum,
  isActive: z.boolean().optional().default(true),
});

export const adminUpdateUserSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  role: RoleEnum.optional(),
  isActive: z.boolean().optional(),
  password: passwordRule.optional(),
});

export const categorySchema = z.object({
  name: z.string().trim().min(2).max(100),
  subject: z.string().trim().min(2).max(100),
  topic: z.string().trim().min(2).max(100),
  description: z.string().trim().max(500).optional().nullable(),
});

export const questionOptionSchema = z.object({
  id: z.string().trim().min(1).max(32),
  text: z.string().trim().min(1, "Option text cannot be empty").max(500),
});

export const questionSchema = z
  .object({
    categoryId: z.string().trim().min(1, "Category is required"),
    statement: z
      .string()
      .trim()
      .min(5, "Question statement must be at least 5 characters")
      .max(5000, "Question statement must be at most 5000 characters"),
    type: QuestionTypeEnum,
    options: z.array(questionOptionSchema).min(2).max(6),
    correctOptionId: z.string().trim().min(1, "Correct option is required"),
    difficulty: DifficultyEnum.default("MEDIUM"),
    marks: z
      .number()
      .positive("Marks must be positive")
      .max(100, "Marks must be at most 100")
      .refine(hasAtMostTwoDecimals, "Marks may have at most 2 decimal places"),
    negativeMarks: z
      .number()
      .min(0, "Negative marks cannot be negative")
      .max(100, "Negative marks must be at most 100")
      .refine(
        hasAtMostTwoDecimals,
        "Negative marks may have at most 2 decimal places"
      )
      .default(0),
    isArchived: z.boolean().optional().default(false),
  })
  .superRefine((val, ctx) => {
    const ids = val.options.map((o) => o.id);
    if (new Set(ids).size !== ids.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Option IDs must be unique",
        path: ["options"],
      });
    }
    const normalizedTexts = val.options.map((o) => o.text.trim().toLowerCase());
    if (new Set(normalizedTexts).size !== normalizedTexts.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Duplicate options are not allowed in the same question",
        path: ["options"],
      });
    }
    if (!ids.includes(val.correctOptionId)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Correct option must match one of the provided options",
        path: ["correctOptionId"],
      });
    }
    if (val.negativeMarks > val.marks) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Negative marks must be between 0 and the question's marks inclusive",
        path: ["negativeMarks"],
      });
    }
    if (val.type === "TRUE_FALSE") {
      const texts = val.options.map((o) => o.text.trim().toLowerCase()).sort();
      if (
        val.options.length !== 2 ||
        texts[0] !== "false" ||
        texts[1] !== "true"
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "True/False questions must have exactly the options True and False",
          path: ["options"],
        });
      }
    }
  });

export const examQuestionInputSchema = z.object({
  questionId: z.string().trim().min(1),
  orderIndex: z.number().int().min(0),
  marksOverride: z.number().positive().max(100).nullable().optional(),
  negativeMarksOverride: z.number().min(0).max(100).nullable().optional(),
});

export const examSchema = z.object({
  title: z
    .string()
    .trim()
    .min(3, "Exam title must be at least 3 characters")
    .max(150),
  description: z.string().trim().max(1000).optional().nullable(),
  subject: z.string().trim().min(2, "Subject is required").max(100),
  instructions: z.string().trim().max(5000).default(""),
  durationMinutes: z.number().int().min(1).max(600),
  totalMarks: z.number().min(0).max(10000),
  passMarks: z.number().min(0).max(10000).nullable().optional(),
  passingPercentage: z.number().min(0).max(100).nullable().optional(),
  negativeMarkingEnabled: z.boolean().default(true),
  negativeMarkingMode: NegativeMarkingModeEnum.optional().default("PER_QUESTION"),
  uniformNegativeMarks: z.number().min(0).max(100).optional().default(0),
  allowNegativeTotal: z.boolean().optional().default(false),
  resultRelease: ResultReleaseModeEnum.optional().default("IMMEDIATE"),
  allowAnswerReview: z.boolean().optional().default(true),
  shuffleQuestions: z.boolean().optional().default(false),
  shuffleOptions: z.boolean().optional().default(false),
  requireFullscreen: z.boolean().optional().default(false),
  status: ExamStatusEnum.optional().default("DRAFT"),
  questions: z.array(examQuestionInputSchema).default([]),
});

export const scheduleSchema = z
  .object({
    examId: z.string().trim().min(1, "Exam is required"),
    title: z.string().trim().min(3, "Schedule title is required").max(150),
    startTime: z.string().datetime({ offset: true }).or(z.string().min(1)),
    endTime: z.string().datetime({ offset: true }).or(z.string().min(1)),
    candidateIds: z.array(z.string().trim().min(1)).default([]),
    candidateEmailsCsv: z.string().max(1048576).optional(),
    status: ScheduleStatusEnum.optional(),
  })
  .superRefine((val, ctx) => {
    const start = new Date(val.startTime);
    const end = new Date(val.endTime);
    if (Number.isNaN(start.getTime())) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Invalid start time",
        path: ["startTime"],
      });
    }
    if (Number.isNaN(end.getTime())) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Invalid end time",
        path: ["endTime"],
      });
    }
    if (!Number.isNaN(start.getTime()) && !Number.isNaN(end.getTime()) && end <= start) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "End time must be after start time",
        path: ["endTime"],
      });
    }
  });

export const saveResponseSchema = z.object({
  questionId: z.string().trim().min(1),
  selectedOptionId: z.string().trim().min(1).nullable(),
  markedForReview: z.boolean().optional(),
  clientSeq: z.number().int().min(0).optional().default(0),
  lastViewedQuestionIndex: z.number().int().min(0).optional(),
});

export const malpracticeEventSchema = z.object({
  eventType: MalpracticeEventEnum,
  clientTime: z.string().datetime({ offset: true }).optional(),
  details: z.record(z.string(), z.unknown()).optional(),
});

export const flagReviewSchema = z.object({
  flagStatus: FlagReviewStatusEnum,
  flagReviewNote: z.string().trim().max(1000).optional().nullable(),
});
