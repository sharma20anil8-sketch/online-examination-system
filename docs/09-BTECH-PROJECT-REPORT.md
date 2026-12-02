# 13–14. B.Tech Project Report Structure & Viva Preparation

---

## 13. Final B.Tech Project Report Structure

### Title
**Design and Implementation of a Secure, Server-Enforced Online Examination System (OES)**

### Abstract
Paper-based and naive web examination workflows frequently suffer from client-side timer tampering, lost responses during transient network failures, duplicate evaluation records under double submission, premature leakage of answer keys before official release, and fragmented administration. This project implements a full-stack **Online Examination System (OES)** built with **Next.js 16.4.6 (App Router, React 19, TypeScript)**, **Tailwind CSS**, **PostgreSQL 16**, and **Prisma ORM 6.19.2**. The architecture enforces strict server-side Role-Based Access Control (`ADMIN`, `EXAMINER`, `CANDIDATE`), database-backed revocable JWT sessions (`UserSession`), ACID transaction locking (`SELECT ... FOR UPDATE` on attempt initialization and atomic `updateMany` finalization), deterministic per-attempt shuffling, wall-clock `expiresAt` synchronization with offline `localStorage` retry buffering, passive integrity event telemetry, and strict policy-driven answer-key sanitization (`resultRelease` and `allowAnswerReview`). Verification across `36/36` Vitest unit tests, ESLint, TypeScript (`tsc --noEmit`), Next.js production build, and live API/concurrency testing against `oes_db` confirms correctness, concurrency safety, and data isolation.

### Suggested Report Chapters

1. **Chapter 1: Introduction**
   - Problem statement: vulnerabilities of unvalidated client-timed online tests and manual paper grading.
   - Motivation: automated objective evaluation, negative marking precision, and role-isolated academic governance.
   - Project scope and high-level summary of delivered roles and workflows.
2. **Chapter 2: Objectives & Literature / Existing System Gaps**
   - Objectives:
     1. Implement server-authoritative RBAC and revocable session authentication.
     2. Build an immutable-snapshot question bank and exam publisher with pre-publish validation.
     3. Guarantee race-free attempt creation, monotonic incremental answer persistence, and single-result idempotent evaluation.
     4. Enforce deadline integrity across client countdowns, API guards, and background sweep jobs.
     5. Prevent premature answer-key disclosure via `Exam.resultRelease` and `Exam.allowAnswerReview`.
3. **Chapter 3: Software Requirements Specification & Design Methodology**
   - Iterative phased Agile/SRS methodology (Foundation → Schema & Migrations → Auth & RBAC → Dashboards & Runner → Security Hardening & Live Verification → Documentation).
   - Reference [01-SRS.md](./01-SRS.md), [03-DATABASE-DESIGN.md](./03-DATABASE-DESIGN.md), and [04-DFD-AND-UML.md](./04-DFD-AND-UML.md).
4. **Chapter 4: System Architecture & Implementation**
   - Technology stack justification (Next.js App Router + PostgreSQL + Prisma + Zod).
   - Deep dives into key algorithms/patterns actually implemented:
     - `deterministicShuffle` (FNV-1a hash + deterministic PRNG seeded by `attemptId`).
     - Row-level `FOR UPDATE` locking in `startOrResumeAttemptInTx`.
     - Atomic claim & re-fetch pattern in `finalizeAttemptInTx`.
     - Wall-clock `calculateRemainingFromExpiresAt` + `sessionStorage` reload recovery in `ExamRunnerClient.tsx`.
     - Answer-key sanitization via `sanitizeResultForCandidate` across 5 candidate endpoints.
5. **Chapter 5: Testing, Verification & Results**
   - Present exact evidence from [07-TESTING-AND-VERIFICATION.md](./07-TESTING-AND-VERIFICATION.md): ESLint pass, `tsc --noEmit` pass, `next build` (`28/28` routes), `36/36` Vitest tests, live `scripts/verify-api.ts` pass, live Phase 5.1 concurrency/security verification pass, and preserved DB baseline (`users: 6, questions: 1, exams: 1, schedules: 1, attempts: 1, results: 1`). Clearly note that `scripts/load-test.ts` was inspected only and browser DOM tests remain future work.
6. **Chapter 6: Conclusion & Future Scope**
   - Summary of verified achievements, security guarantees, known limitations (in-memory rate limiter, external sweep trigger, objective questions only), and future enhancements (Redis rate limiting, Playwright E2E tests, email notifications, descriptive grading).
7. **References**
   - Next.js 16 Documentation (`https://nextjs.org/docs`)
   - Prisma ORM 6 Documentation (`https://www.prisma.io/docs`)
   - PostgreSQL 16 Explicit Locking & Concurrency Control (`https://www.postgresql.org/docs/16/explicit-locking.html`)
   - OWASP Session Management & Cross-Site Request Forgery Prevention Cheat Sheets (`https://cheatsheetseries.owasp.org`)
   - Zod Schema Validation (`https://zod.dev`) & `jose` JWT Library (`https://github.com/panva/jose`)

---

## 14. Viva Questions & Answers (Grounded in Actual Code)

1. **Q: How does OES prevent a candidate from bypassing the exam timer by modifying client JavaScript or pausing their browser tab?**
   - **A:** The client timer in `ExamRunnerClient.tsx` computes remaining seconds from `expiresAt - (nowMs + serverClockOffsetMs)` (using `calculateRemainingFromExpiresAt`) rather than decrementing a local counter, and re-syncs with `/api/attempts/[attemptId]` every 30s. Authoritatively, `expiresAt` is persisted in PostgreSQL via `calculateAttemptExpiry(startedAt, durationMinutes, schedule.endTime)`, and every response save (`PUT /responses` returns `410`), attempt load (`GET /attempts/[attemptId]`), manual submit (`POST /submit` with 5s grace), and `POST /api/internal/sweep` enforces expiry server-side.

2. **Q: What happens if a candidate clicks "Submit" twice rapidly or submits right as auto-submit triggers? Could two `Result` rows be created?**
   - **A:** No. Inside `finalizeAttemptInTx` (`lib/attempt-service.ts`), `tx.examAttempt.updateMany` atomically claims the row only `WHERE id = attemptId AND status = 'IN_PROGRESS'`. Only one transaction can get `claimed.count === 1` and run `tx.result.upsert`. Any concurrent transaction gets `claimed.count === 0`, re-fetches the latest `ExamAttempt` and existing `Result`, and returns `alreadySubmitted: true`. Additionally, `Result.attemptId` has a PostgreSQL `@unique` constraint.

3. **Q: How did you solve simultaneous "Start Exam" race conditions without changing the Prisma schema?**
   - **A:** `startOrResumeAttemptInTx` executes `SELECT "id", "maxAttempts" FROM "EligibleCandidate" WHERE "scheduleId" = ... AND "userId" = ... FOR UPDATE` inside `prisma.$transaction`. PostgreSQL locks only that single candidate-schedule eligibility row, serializing simultaneous start requests from the same user so the second request waits, reads the committed first attempt, and resumes it (`200`) instead of colliding on `@@unique([scheduleId, userId, attemptNumber])` or exceeding `maxAttempts` (while different candidates do not block each other).

4. **Q: How do you guarantee a candidate cannot see correct answers before release or when `allowAnswerReview` is disabled?**
   - **A:** Active exam fetches (`GET /api/attempts/[attemptId]`) use an explicit Prisma `select` omitting `correctOptionId` and `correctOptionSnapshot`. Post-submission candidate endpoints (`POST /submit`, `PUT /responses` `410`, `GET /attempts/[attemptId]`, `GET /schedules/[id]`, `GET /results/[attemptId]`) enforce `isResultReleasedToCandidate` and `sanitizeResultForCandidate` (`lib/evaluation.ts`): results are `null` (`403` on scorecard) before `schedule.endTime` under `AFTER_SCHEDULE_END`, and `questionScores` (which stores `correctOptionId`) plus `breakdown` are stripped whenever `allowAnswerReview` is `false`.

5. **Q: Why does `Exam` store snapshots on `ExamQuestion` (`statementSnapshot`, `optionsSnapshot`, `correctOptionSnapshot`) instead of reading only from `Question`?**
   - **A:** So that editing or archiving a question in the Question Bank never corrupts historical exams, ongoing attempts, or already-evaluated scorecards. Furthermore, `BR-05` blocks modifying a published exam's questions or scoring rules once any attempt exists.

6. **Q: How does reload recovery restore an active exam directly without letting an unauthorized tab bypass exam instructions?**
   - **A:** When a candidate checks the instruction acknowledgment in the Lobby and starts/resumes, `ExamRunnerClient.tsx` stores a tab-scoped marker `oes_ack_attempt_${attemptId}` in `sessionStorage` and clears it on submission. On page refresh, `ExamRunnerClient` fetches `GET /api/schedules/[id]`, confirms the active attempt and tab marker, verifies state with `GET /api/attempts/[attemptId]` (without `takeover=true`), and restores questions, saved PostgreSQL responses, pending `localStorage` saves (`oes_pending_${attemptId}`), `lastViewedQuestionIndex`, and timer directly. Different tabs or login sessions (`sessionMoved`) stay on the Lobby requiring manual acknowledgment.

7. **Q: How does authentication work, and how are inactive or logged-out sessions invalidated?**
   - **A:** Login issues an `HS256` JWT signed with `jose` (`AUTH_SECRET >= 16` chars, no dev fallback) inside an HTTP-only `oes_session` cookie tied to a `UserSession` row in PostgreSQL. `getCurrentUser()` verifies both the JWT and the DB row (`revokedAt === null`, `user.isActive === true`, `now <= expiresAt`, and `30m` inactivity timeout bypassed only during active `IN_PROGRESS` attempts). Logout (`POST /api/auth/logout`) and Admin user deactivation (`PATCH /api/admin/users/[id]`) set `revokedAt`, immediately invalidating existing cookies (`FR-AUTH-08`, `SEC-12`).

8. **Q: What happens if a candidate hits a network blip while answering questions, or answers arrive out of order?**
   - **A:** Failed `PUT /responses` calls queue in `localStorage` under `oes_pending_${attemptId}` and retry every `4s` and on browser `online` events. Each change increments a monotonic `clientSeq`; the API ignores any save where `clientSeq <= existingResponse.clientSeq` so slow/stale network requests cannot overwrite newer answers (`FR-AS-03`).

9. **Q: Do malpractice signals (`TAB_SWITCH`, `FULLSCREEN_EXIT`, etc.) automatically deduct marks or fail the candidate?**
   - **A:** No. `POST /api/attempts/[attemptId]/events` logs the `ActivityLog` and sets `isFlagged = true` for human review (`PENDING` → `REVIEWED` / `DISMISSED` / `ESCALATED` via `PATCH /flag-review`), keeping evaluation scores strictly determined by responses and configured marking rules.

10. **Q: How are secrets handled for session signing and the internal sweep endpoint?**
    - **A:** Both `AUTH_SECRET` (`lib/session.ts`) and `SWEEP_SECRET` (`app/api/internal/sweep/route.ts`) are validated at use time (`>= 16` chars) with zero hardcoded fallbacks. `sweep/route.ts` verifies `x-sweep-secret` / `Bearer` tokens using constant-time `crypto.timingSafeEqual` over SHA-256 digests and logs only safe error metadata with a generated `referenceId` (`lib/logger.ts`), never printing secret values.
