# 8. Module Descriptions

Every module in OES separates Next.js UI rendering (`app/`, `components/`) from server-side authorization (`lib/auth.ts`, `lib/authorize.ts`) and transactional persistence (`lib/attempt-service.ts`, `lib/evaluation.ts`, `prisma/schema.prisma`).

## 8.1 Administrator Module

- **UI & Entry Point:** [app/admin/page.tsx](../app/admin/page.tsx) (SSR guarded via `requirePageUser([Role.ADMIN])`) rendering [components/AdminDashboardClient.tsx](../components/AdminDashboardClient.tsx) inside [components/DashboardShell.tsx](../components/DashboardShell.tsx).
- **APIs:**
  - `GET /api/admin/overview` ([app/api/admin/overview/route.ts](../app/api/admin/overview/route.ts))
  - `GET / POST /api/admin/users` ([app/api/admin/users/route.ts](../app/api/admin/users/route.ts))
  - `PATCH /api/admin/users/[id]` ([app/api/admin/users/%5Bid%5D/route.ts](../app/api/admin/users/%5Bid%5D/route.ts))
  - `GET / PATCH /api/admin/settings` ([app/api/admin/settings/route.ts](../app/api/admin/settings/route.ts))
- **Capabilities:**
  - **Platform Monitor:** Aggregates user/question/exam/schedule counts, ongoing vs upcoming vs completed schedules, average percentage, pass rate, active `IN_PROGRESS` attempts (polled every `15s` in the overview tab), and Recharts role/metric visualizations.
  - **User Management:** Lists and filters users by role, active status, or search text; creates `ADMIN`/`EXAMINER`/`CANDIDATE` accounts; updates name, role, active status, or password; revokes active `UserSession` rows immediately upon account deactivation (`SEC-12`); resets `failedLoginCount`/`lockedUntil` on re-activation; prevents self-deactivation, self-downgrade, and disabling the last active `ADMIN` (`FR-AUTH-11`).
  - **System Policies & Audit Logs:** Toggles `allowCandidateSelfRegistration` in `SystemSetting` and queries the latest 100 `ActivityLog` rows filtered by `userId`, `eventType` (22 event types), and date range (`from`/`to`).

## 8.2 Examiner Module

- **UI & Entry Points:** [app/examiner/page.tsx](../app/examiner/page.tsx) (`requirePageUser([Role.EXAMINER, Role.ADMIN])`) rendering [components/ExaminerDashboardClient.tsx](../components/ExaminerDashboardClient.tsx), plus shared scorecard view [app/results/[attemptId]/page.tsx](../app/results/%5BattemptId%5D/page.tsx).
- **APIs:**
  - Categories & Questions: `/api/categories`, `/api/questions`, `/api/questions/[id]`
  - Exams: `/api/exams`, `/api/exams/[id]`, `/api/exams/[id]/publish`, `/api/exams/[id]/clone`
  - Scheduling & Re-attempts: `/api/schedules`, `/api/schedules/[id]`, `/api/schedules/[id]/reattempt`
  - Reports & Integrity Review: `/api/examiner/reports`, `/api/attempts/[attemptId]/flag-review`
- **Capabilities:**
  - **Question Bank:** Authors `MCQ` (2–6 options) and `TRUE_FALSE` items with category (`subject`, `topic`), difficulty, marks, negative marks, live candidate preview, search/multi-filter, 20-item pagination, edit, and archive-safe deletion (`isArchived: true` when already linked to exams).
  - **Exam Builder:** Configures duration, total marks, pass marks/percentage, negative marking (`OFF` / `PER_QUESTION` / `UNIFORM`, `allowNegativeTotal`), `resultRelease`, `allowAnswerReview`, shuffling, and fullscreen requirement. Pre-publish checks run `validateExamForPublish`; once candidate attempts exist on a published exam, structural edits return `409` (`BR-05`), and cloning creates a `DRAFT` copy.
  - **Scheduling & Eligibility:** Defines exam windows (`startTime < endTime`), assigns candidates individually or via bulk CSV email upload (`parseCandidateEmailsCsv`), triggers `EXAM_SCHEDULED` notifications, extends deadlines safely (`EC-09`), cancels non-completed schedules, and grants individual re-attempts (`maxAttempts += 1`).
  - **Analytics & Flag Review:** Views exam-level score/pass summaries, per-question accuracy breakdown, CSV export (`?format=csv`), and flagged-attempt review queue (`PENDING`, `REVIEWED`, `DISMISSED`, `ESCALATED` with review notes) without altering candidate marks.

## 8.3 Candidate Module

- **UI & Entry Points:**
  - [app/candidate/page.tsx](../app/candidate/page.tsx) → [components/CandidateDashboardClient.tsx](../components/CandidateDashboardClient.tsx) (My Exams, Results & History, Notifications)
  - [app/exam/[scheduleId]/page.tsx](../app/exam/%5BscheduleId%5D/page.tsx) → [components/ExamRunnerClient.tsx](../components/ExamRunnerClient.tsx) (Lobby & Distraction-Free Exam Runner)
  - [app/candidate/results/[attemptId]/page.tsx](../app/candidate/results/%5BattemptId%5D/page.tsx) → [components/ScorecardView.tsx](../components/ScorecardView.tsx) (Evaluation Scorecard & Printable PDF)
- **APIs:**
  - `/api/schedules`, `/api/schedules/[id]`
  - `/api/attempts/start`, `/api/attempts/[attemptId]`, `/api/attempts/[attemptId]/responses`, `/api/attempts/[attemptId]/submit`, `/api/attempts/[attemptId]/events`
  - `/api/results/[attemptId]`, `/api/notifications`
- **Capabilities:**
  - **Exam Discovery & Reminders:** Views eligible available, upcoming, and completed schedules; syncs `24h` / `1h` reminder notifications (`syncUpcomingRemindersForUser`) and marks notifications read.
  - **Secure Lobby & Direct Refresh Recovery:** Reviews exam rules and negative marking policy; ticks mandatory acknowledgement to start/resume. Tab acknowledgement (`sessionStorage` key `oes_ack_attempt_${attemptId}`) enables direct reload recovery into the running exam interface after server verification, while cross-session attempts require explicit takeover confirmation.
  - **Exam Execution:** Deterministic shuffled questions/options, question palette (visited, answered, marked-for-review, answered-and-marked), keyboard shortcuts (`N` next, `P` previous, `M` mark review, `1–6` options, `?` help), wall-clock `expiresAt` timer with 30s server sync, monotonic `clientSeq` saves, offline `localStorage` queue (`oes_pending_${attemptId}`) with 4s/online retries, focus/copy/fullscreen telemetry logging, and automatic/manual confirmation submission.
  - **Scorecard & Release Filtering:** Views official summary and printable view; question-by-question answer review renders only when authorized by `Exam.resultRelease` and `Exam.allowAnswerReview`.

## 8.4 Core Shared Security & Engine Modules

- [lib/auth.ts](../lib/auth.ts) & [lib/session.ts](../lib/session.ts): `UserSession` validation, `bcryptjs` hashing, `jose` HS256 JWT (`AUTH_SECRET >= 16` chars), 30m inactivity timeout (suspended during active attempts), SSR/API auth helpers (`requirePageUser`, `requireApiUser`).
- [lib/authorize.ts](../lib/authorize.ts): Central `authorize(actor, action, resource)` RBAC + ownership policy helper.
- [lib/evaluation.ts](../lib/evaluation.ts): Deterministic scoring, negative marking, expiry math (`calculateAttemptExpiry`, `calculateRemainingFromExpiresAt`), `isResultReleasedToCandidate`, `sanitizeResultForCandidate`, publish validation.
- [lib/attempt-service.ts](../lib/attempt-service.ts): `startOrResumeAttemptInTx` (`FOR UPDATE` row lock) and `finalizeAttemptInTx` (atomic `updateMany` claim + `Result.upsert` + re-fetch on concurrent loss).
- [app/api/internal/sweep/route.ts](../app/api/internal/sweep/route.ts): External cron endpoint (`x-sweep-secret` verified with SHA-256 `crypto.timingSafeEqual`) sweeping overdue attempts (`take: 200`) and creating 24h/1h reminder batches.
