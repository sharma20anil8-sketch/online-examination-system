# 9. API Documentation

All mutating `/api/*` endpoints (excluding `/api/internal/*`) validate same-origin `Origin` headers in [proxy.ts](../proxy.ts). Protected routes require an active `oes_session` HTTP-only cookie backed by a non-revoked PostgreSQL `UserSession` (`401` if unauthenticated, `403` if insufficient role or failed ownership).

## 9.1 Authentication & Health

| Method & Path | Access | Description & Key Responses |
| :--- | :--- | :--- |
| `GET /api/health` | Public | Runs `SELECT 1` against PostgreSQL. `200` `{"status":"ok","db":"connected"}` or `503`. |
| `POST /api/auth/login` | Public | Validates credentials via Zod & `bcryptjs`. Locks for `15m` (`429`) after `5` failed attempts; rate-limited (`20/min` per IP+email, `500/min` per IP). Sets `oes_session` cookie. |
| `POST /api/auth/register` | Public (Policy) | Candidate-only registration. Returns `403` when `allowCandidateSelfRegistration` is `false`, `409` on duplicate email, `201` on success. |
| `POST /api/auth/logout` | Any | Revokes `UserSession.revokedAt`, deletes `oes_session`, logs `LOGOUT`. |
| `GET /api/auth/me` | Public / Auth | Returns `{ user, allowCandidateSelfRegistration }` (`user: null` if signed out). |

## 9.2 Admin Endpoints

| Method & Path | Access | Description & Key Responses |
| :--- | :--- | :--- |
| `GET /api/admin/overview` | `ADMIN` | Platform KPI counts, schedules, active `IN_PROGRESS` attempts, and up to `100` filtered `ActivityLog` entries (`userId`, `eventType`, `from`, `to`). |
| `GET /api/admin/users` | `ADMIN`, `EXAMINER` | Lists users with optional `role`, `status`, and `search` filters (used by Examiners when selecting schedule candidates). |
| `POST /api/admin/users` | `ADMIN` | Creates user with specified role and active flag (`409` duplicate email, `201` created). |
| `PATCH /api/admin/users/[id]` | `ADMIN` | Updates name, role, active state, or password. Blocks self-deactivation/downgrade and protects last active admin (`400`). Revokes sessions on deactivation. |
| `GET / PATCH /api/admin/settings` | `ADMIN` | Reads or updates `allowCandidateSelfRegistration` boolean setting (`POLICY_UPDATED` logged). |

## 9.3 Question Bank & Exams

| Method & Path | Access | Description & Key Responses |
| :--- | :--- | :--- |
| `GET / POST /api/categories` | `ADMIN`, `EXAMINER` | Lists or creates `QuestionCategory` (`409` duplicate `[subject, topic]`). |
| `GET / POST /api/questions` | `ADMIN`, `EXAMINER` | Lists paginated (`20`/page) questions scoped to owner for `EXAMINER`; creates `MCQ`/`TRUE_FALSE` questions (`201`). |
| `PATCH / DELETE /api/questions/[id]` | `ADMIN`, Owning `EXAMINER` | Updates question fields (`403` non-owner) or soft-archives (`isArchived: true`) if used in exams (`DELETE` removes unlinked questions). |
| `GET / POST /api/exams` | `ADMIN`, `EXAMINER` | Lists exams (scoped to owner for `EXAMINER`) or creates `DRAFT`/`PUBLISHED` exam (runs `validateExamForPublish` if publishing immediately, returning `400` with `validationErrors[]` on failure). |
| `GET / PATCH / DELETE /api/exams/[id]` | `ADMIN`, Owning `EXAMINER` | Fetches, edits (`409` if published exam already has attempts per `BR-05`), or deletes unattempted exams. |
| `POST /api/exams/[id]/publish` | `ADMIN`, Owning `EXAMINER` | Runs `validateExamForPublish`, snapshots/transitions exam to `PUBLISHED`, logs `EXAM_PUBLISHED`. |
| `POST /api/exams/[id]/clone` | `ADMIN`, Owning `EXAMINER` | Clones an exam and its `ExamQuestion` snapshots into a new `DRAFT` exam (`201`). |

## 9.4 Scheduling, Notifications & Re-attempts

| Method & Path | Access | Description & Key Responses |
| :--- | :--- | :--- |
| `GET / POST /api/schedules` | All (`GET`), `ADMIN`/`EXAMINER` (`POST`) | Candidates see eligible non-cancelled schedules (with results gated by `resultRelease`, summary fields only). Examiners see own schedules. `POST` validates published exam & future/valid window and supports `candidateIds` + `candidateEmailsCsv` (returning `unknownEmails[]`). |
| `GET / PATCH / DELETE /api/schedules/[id]` | All Eligible / Owner | `GET` returns schedule lobby & filtered attempts (sanitized by `sanitizeResultForCandidate`). `PATCH` enforces `FR-SC-04` post-start restrictions and `EC-09` deadline extension propagation. |
| `POST /api/schedules/[id]/reattempt` | `ADMIN`, Owning `EXAMINER` | Increments `EligibleCandidate.maxAttempts` for `{ userId }` and notifies candidate (`REATTEMPT_GRANTED`). |
| `GET / PATCH /api/notifications` | Any Authenticated | Fetches latest `30` notifications (syncs upcoming 24h/1h candidate reminders) and marks individual/all notifications as read. |

## 9.5 Examination Engine, Results & Internal Sweep

| Method & Path | Access | Description & Key Responses |
| :--- | :--- | :--- |
| `POST /api/attempts/start` | `CANDIDATE` | `{ scheduleId }` → executes `startOrResumeAttemptInTx` with PostgreSQL `FOR UPDATE` lock on `EligibleCandidate`. Returns `201` (new), `200` (`resumed: true` active attempt), `403` (not eligible / pre-start / ended), or `409` (`maxAttempts` reached). |
| `GET /api/attempts/[attemptId]` | Owner `CANDIDATE`, Owning `EXAMINER`, `ADMIN` | Auto-finalizes if overdue (`now >= expiresAt`), optionally updates `activeSessionId` if `?takeover=true`, returns deterministically shuffled questions **without** `correctOptionId`/`correctOptionSnapshot`. For `CANDIDATE`, `result` is filtered via `sanitizeResultForCandidate`. |
| `PUT /api/attempts/[attemptId]/responses` | Owner `CANDIDATE` | Saves `{ questionId, selectedOptionId, markedForReview?, clientSeq, lastViewedQuestionIndex? }` (`clientSeq` monotonic guard; `409` `sessionMoved` on stale tab; `410` auto-submits if `now > expiresAt` with `result` filtered via `sanitizeResultForCandidate`). |
| `POST /api/attempts/[attemptId]/submit` | Owner `CANDIDATE` | `{ auto?: boolean }` → atomically claims & evaluates via `finalizeAttemptAndEvaluate`. Returns `410` if manual and past 5s grace (`expiresAt + 5000`), or `200`. Filters `result` with `isResultReleasedToCandidate` & `sanitizeResultForCandidate` (`result: null` when withheld; `questionScores` omitted when `allowAnswerReview=false`). |
| `POST /api/attempts/[attemptId]/events` | Owner `CANDIDATE` | Logs malpractice telemetry events and marks `ExamAttempt.isFlagged = true` without affecting score. |
| `PATCH /api/attempts/[attemptId]/flag-review` | `ADMIN`, Owning `EXAMINER` | Updates `flagStatus` (`PENDING`, `REVIEWED`, `DISMISSED`, `ESCALATED`) and `flagReviewNote`; logs `FLAG_REVIEWED`. |
| `GET /api/results/[attemptId]` | Owner `CANDIDATE`, Owning `EXAMINER`, `ADMIN` | Returns `409` if still `IN_PROGRESS`. For `CANDIDATE`, returns `403` if `AFTER_SCHEDULE_END` before `endTime`; returns `breakdown: []` and omits `result.questionScores` when `allowAnswerReview=false`. Logs `RESULT_ACCESSED` for staff. |
| `GET /api/examiner/reports` | `ADMIN`, `EXAMINER` | Aggregates exam statistics, question accuracy, and flagged attempt queues; supports `?format=csv` download. |
| `POST /api/internal/sweep` | Internal Secret (`x-sweep-secret`) | Validates `SWEEP_SECRET` via constant-time digest check (`401` invalid, `500` missing secret). Finalizes up to `200` overdue attempts and generates `24h`/`1h` reminders. |
