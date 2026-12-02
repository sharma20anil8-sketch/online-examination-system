# 1. Software Requirements Specification (SRS)

## 1.1 Purpose & Scope

The **Online Examination System (OES)** is a centralized, web-based academic assessment platform designed to digitize and enforce the complete examination lifecycle:

- Role-based user provisioning and authentication (`ADMIN`, `EXAMINER`, `CANDIDATE`)
- Categorized objective question banking (`MCQ`, `TRUE_FALSE`)
- Configurable examination assembly, validation, publishing, and cloning
- Time-windowed scheduling with candidate cohort eligibility and CSV email import
- Server-timed, distraction-free exam delivery with offline retry recovery
- Transactional automatic evaluation with negative marking and configurable result-release/review controls
- Integrity event logging (focus/copy/fullscreen signals) with human review workflow and analytics reporting

## 1.2 User Classes & Characteristics

| Role | Code Enum | Capabilities & Boundaries |
| :--- | :--- | :--- |
| **Administrator** | `ADMIN` | Manages users, roles, account activation/lockouts, global candidate self-registration policy (`SystemSetting`), platform KPIs, active attempt monitor, and system audit logs. |
| **Examiner** | `EXAMINER` | Creates/edits/archives own questions (`createdById`), authors/publishes/clones own exams, creates/updates/cancels schedules, grants re-attempts, exports reports/CSV, and reviews flagged activity signals on own exams. Cannot access or modify another examiner's resources (`BR-10`). |
| **Candidate** | `CANDIDATE` | Views eligible scheduled exams and notifications, enters exam lobby, executes timed attempts within eligibility window, reviews own released scorecards, and cannot access question banks, administrative routes, or other candidates' data. |

## 1.3 Functional Requirements (Implemented)

### Authentication & Session Management
- **FR-AUTH-01:** Candidate self-registration (`POST /api/auth/register`) governed by global admin setting `allowCandidateSelfRegistration` (default `true`).
- **FR-AUTH-02:** Email/password authentication (`POST /api/auth/login`) using `bcryptjs` password verification and Zod validation.
- **FR-AUTH-03:** Account brute-force protection locks login for `15` minutes (`429`) after `5` consecutive failed attempts (`failedLoginCount >= 5`), logged via `LOGIN_FAILED`.
- **FR-AUTH-04:** Database-backed sessions (`UserSession`) paired with HS256-signed HTTP-only `oes_session` cookies (`maxAge = 12h`, `sameSite = "lax"`).
- **FR-AUTH-05:** `30`-minute inactivity timeout (`SESSION_INACTIVITY_MS`) enforced in `getCurrentUser()`, automatically **bypassed** while the user has an active unexpired `IN_PROGRESS` `ExamAttempt` (`FR-AUTH-07`).
- **FR-AUTH-06:** Server-side logout (`POST /api/auth/logout`) sets `UserSession.revokedAt`, immediately invalidating the JWT cookie (`FR-AUTH-08`).
- **FR-AUTH-07:** Last-admin protection prevents administrators from deactivating themselves, downgrading themselves, or disabling the final remaining active `ADMIN` (`FR-AUTH-11`).

### Question Bank & Categories
- **FR-QB-01:** Manage question categories (`GET/POST /api/categories`) unique by `(subject, topic)`.
- **FR-QB-02:** Author `MCQ` (2–6 options) and `TRUE_FALSE` questions with statement, difficulty (`EASY`, `MEDIUM`, `HARD`), positive `marks`, non-negative `negativeMarks`, and `correctOptionId`.
- **FR-QB-03:** Search, multi-filter (category, subject, topic, difficulty, type, archived toggle), and paginate (`20` per page) examiner-owned questions (`GET /api/questions`).
- **FR-QB-04:** Safe deletion (`DELETE /api/questions/[id]`): questions referenced by `ExamQuestion` are soft-archived (`isArchived: true`) rather than hard-deleted so historical exams remain intact.

### Exam Assembly, Publishing & Cloning
- **FR-EX-01:** Configure exam metadata: title, subject, instructions, `durationMinutes`, `totalMarks`, optional `passMarks` / `passingPercentage`, negative marking (`OFF`, `PER_QUESTION`, `UNIFORM`, `uniformNegativeMarks`, `allowNegativeTotal`), `resultRelease` (`IMMEDIATE` | `AFTER_SCHEDULE_END`), `allowAnswerReview`, `shuffleQuestions`, `shuffleOptions`, and `requireFullscreen`.
- **FR-EX-02:** Deterministic seeded Fisher-Yates shuffling (`deterministicShuffle`) seeded by `attemptId` (questions) and `${attemptId}:${questionId}` (options) keeps question/option order consistent across page reloads.
- **FR-EX-03:** Snapshot exam question properties (`statementSnapshot`, `optionsSnapshot`, `correctOptionSnapshot`, `marksOverride`, `negativeMarksOverride`) onto `ExamQuestion` rows.
- **FR-EX-04:** Pre-publish validation (`validateExamForPublish` + `POST /api/exams/[id]/publish`) verifies non-empty instructions, valid duration/marks, zero duplicate questions, valid `correctOptionId`, sum of question marks matching `totalMarks`, and valid pass thresholds.
- **FR-EX-05:** Exam cloning (`POST /api/exams/[id]/clone`) creates an editable `DRAFT` copy (`"(Copy)"`) preserving questions and scoring configuration.

### Scheduling & Eligibility
- **FR-SC-01:** Schedule published exams with `startTime < endTime` and assign eligible candidates by ID selection and/or CSV email upload (`parseCandidateEmailsCsv`), returning any unrecognized `unknownEmails` without blocking valid assignments.
- **FR-SC-02:** Automatic in-app `EXAM_SCHEDULED`, `SCHEDULE_UPDATED`, `EXAM_CANCELLED`, and `REMINDER_24H` / `REMINDER_1H` notifications.
- **FR-SC-03:** Post-start schedule edits (`FR-SC-04` in `PATCH /api/schedules/[id]`) forbid changing title, `startTime`, or eligible candidates once `now >= startTime`; extending `endTime` proportionally updates active `IN_PROGRESS` attempts' `expiresAt` (`EC-09`).
- **FR-SC-04:** Examiners/Admins can grant targeted re-attempts (`POST /api/schedules/[id]/reattempt`), incrementing `EligibleCandidate.maxAttempts`.

### Exam Runner, Persistence & Integrity
- **FR-AS-01:** Concurrent-safe attempt initialization (`startOrResumeAttemptInTx` via `POST /api/attempts/start`) enforces schedule window, published state, eligibility, and `maxAttempts` using row-level `FOR UPDATE` locking on `EligibleCandidate`.
- **FR-AS-02:** Single active writer session lock (`activeSessionId`) detects multi-tab/session access (`sessionMoved`) and supports explicit takeover (`?takeover=true`).
- **FR-AS-03:** Incremental response persistence (`PUT /api/attempts/[attemptId]/responses`) upserts `CandidateResponse` and rejects out-of-order saves whose `clientSeq <= existingResponse.clientSeq`.
- **FR-AS-04:** Client-side wall-clock timer calculates remaining time directly from `expiresAt - (nowMs + serverClockOffsetMs)`, synced every `30s` with `/api/attempts/[attemptId]`, auto-submitting on expiry (`ExamRunnerClient.tsx`).
- **FR-AS-05:** Client offline buffer (`localStorage` key `oes_pending_${attemptId}`) retries failed saves every `4s` and on browser `online` events; tab-scoped acknowledgement (`sessionStorage` key `oes_ack_attempt_${attemptId}`) enables direct reload recovery into the running exam after server verification.
- **FR-MP-01:** Malpractice telemetry (`POST /api/attempts/[attemptId]/events`) logs `TAB_SWITCH`, `PAGE_LEAVE`, `COPY_PASTE`, `RIGHT_CLICK`, `FULLSCREEN_EXIT`, and `FULLSCREEN_BLOCKED` and marks `ExamAttempt.isFlagged = true` strictly for human review (`PATCH /api/attempts/[attemptId]/flag-review`) **without altering scores**.

### Evaluation, Scorecards & Reporting
- **FR-EV-01:** Transactional atomic finalization (`finalizeAttemptInTx`) prevents duplicate `Result` rows and evaluates objective responses deterministically (`evaluateAttemptResponses`).
- **FR-EV-02:** Result-release and answer-key filtering enforces both `Exam.resultRelease` and `Exam.allowAnswerReview` across all candidate-facing endpoints (`submit`, `responses`, `attempts/[attemptId]`, `schedules/[id]`, `results/[attemptId]`).
- **FR-RP-01:** Examiner analytics (`GET /api/examiner/reports`) provide exam averages, pass rates, question-level accuracy, flagged-attempt review queues, and CSV export (`?format=csv`).

## 1.4 Business Rules Enforced in Code

| Rule ID | Enforcement Description | Primary Code Location |
| :--- | :--- | :--- |
| **BR-03** | Attempt expiry = `min(startedAt + durationMinutes, schedule.endTime)`. | [lib/evaluation.ts](../lib/evaluation.ts) (`calculateAttemptExpiry`) |
| **BR-05** | Published exams with existing candidate attempts cannot have questions, marks, or negative-marking rules modified (`409`). | [app/api/exams/[id]/route.ts](../app/api/exams/%5Bid%5D/route.ts) |
| **BR-07 / BR-08** | Negative marking respects `OFF` / `PER_QUESTION` / `UNIFORM`; `obtainedMarks` floors at `0` unless `allowNegativeTotal` is `true`. | [lib/evaluation.ts](../lib/evaluation.ts) (`evaluateAttemptResponses`) |
| **BR-10** | Examiners can only view/manage questions, exams, schedules, attempts, flags, and reports they own (`createdById === user.id`). | [lib/authorize.ts](../lib/authorize.ts) & API route handlers |
| **BR-13** | Candidate results under `AFTER_SCHEDULE_END` remain hidden (`403` / `null`) until `now >= schedule.endTime`; answer keys (`questionScores` & `breakdown`) remain hidden whenever `allowAnswerReview === false`. | [lib/evaluation.ts](../lib/evaluation.ts) (`isResultReleasedToCandidate`, `sanitizeResultForCandidate`) |

## 1.5 Non-Functional Requirements

- **Security:** HTTP-only signed JWT cookies (`HS256`), `Origin` CSRF rejection on mutating `/api/*` routes (`proxy.ts`), constant-time `SWEEP_SECRET` verification (`crypto.timingSafeEqual`), strict secret presence checks (`>= 16` chars for `AUTH_SECRET` & `SWEEP_SECRET`, no dev fallbacks), security headers (`X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`) in `next.config.ts`.
- **Reliability & Concurrency:** Transactional atomic claim (`updateMany` where `status = IN_PROGRESS`), `Result.attemptId @unique`, row-level `FOR UPDATE` serialization in `startOrResumeAttemptInTx`, monotonic `clientSeq`, 4-layer timer expiry enforcement (client tick, `PUT /responses`, `GET /attempts/[id]`, `POST /api/internal/sweep`).
- **Maintainability:** Strict TypeScript (`tsconfig.json`), ESLint (`npm run lint`), Vitest unit test suite (`npm test`), CI pipeline (`.github/workflows/ci.yml`).
