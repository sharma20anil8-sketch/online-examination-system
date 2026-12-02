# 10–11. Testing Documentation, Known Limitations & Future Enhancements

## 10.1 Automated Quality & Unit Test Summary (Phase 5.1)

All automated checks were executed in `/Users/anilsharma/Desktop/Se project 2` after the final Phase 5.1 code changes:

| Check | Command | Outcome | Notes |
| :--- | :--- | :--- | :--- |
| **ESLint** | `npm run lint` | **PASS** (exit `0`) | Zero lint errors or warnings |
| **TypeScript Typecheck** | `npx tsc --noEmit` | **PASS** (exit `0`) | Clean strict compilation across app, routes, scripts, and tests |
| **Unit & Handler Tests** | `npm test` (`vitest run`) | **PASS** (**36/36 tests** across **5 test files**) | Details below |
| **Production Build** | `npm run build` | **PASS** (exit `0`) | Next.js `16.4.6` (Turbopack), `28/28` pages generated |

### Unit Test Suite Breakdown (`36/36` Passed)

| Test File | Tests | Scope Verified |
| :--- | :--- | :--- |
| [tests/authorize.test.ts](../tests/authorize.test.ts) | `4` | Central `authorize()` matrix: inactive users denied, admin-only controls, `BR-10` examiner ownership boundaries, candidate attempt/result isolation. |
| [tests/evaluation.test.ts](../tests/evaluation.test.ts) | `13` | `calculateAttemptExpiry` (`BR-03`), `getRemainingSeconds`, `calculateRemainingFromExpiresAt` (wall-clock accuracy & server clock offset), `isResultReleasedToCandidate`, `sanitizeResultForCandidate` (`allowAnswerReview=false`, `AFTER_SCHEDULE_END`), negative marking (`OFF`, `PER_QUESTION`, `UNIFORM`, `allowNegativeTotal`), `validateExamForPublish`, `deterministicShuffle`. |
| [tests/session.test.ts](../tests/session.test.ts) | `4` | `signSessionToken` / `verifySessionToken` (`HS256`), tampered JWT rejection, strict `AUTH_SECRET` (`>= 16` chars, throws on missing/short with no dev fallback), `bcryptjs` hash/verify. |
| [tests/validation.test.ts](../tests/validation.test.ts) | `5` | `questionSchema`, `scheduleSchema`, `registerSchema`, `malpracticeEventSchema`, `parseCandidateEmailsCsv`. |
| [tests/security-hardening.test.ts](../tests/security-hardening.test.ts) | `10` | *(Mocks `@/lib/db` and `@/lib/auth`)* Tests `POST /submit`, `PUT /responses` (`410`), `GET /attempts/[attemptId]`, `GET /schedules/[id]`, and `GET /results/[attemptId]` under `IMMEDIATE` / `AFTER_SCHEDULE_END` / `allowAnswerReview=false` + staff access; `startOrResumeAttemptInTx` serialized `FOR UPDATE` locking & `maxAttempts` `409`; `finalizeAttemptInTx` stale-status fix; `SWEEP_SECRET` missing (`500`, zero secret leakage) and auth (`401`/`200`). |

## 10.2 Live API & Database Verification Results (Phase 5.1)

Executed against the live local Next.js server (`http://127.0.0.1:3000`) and Docker PostgreSQL 16 (`oes_db`):

1. **Server Health (`GET /api/health`):** `PASS` — `200 OK` (`{"status":"ok","db":"connected"}`).
2. **SRS Acceptance Script (`npx tsx --env-file=.env scripts/verify-api.ts`):** `PASS` — exited `0` (`ALL SRS ACCEPTANCE CRITERIA VERIFIED!`), verifying AC-01..AC-18, login lockouts, logout session revocation, question/exam validation, cloning, schedule CSV upload, `clientSeq` stale save protection, `BR-05` published exam lock, malpractice flagging, concurrent double-submit idempotency, flag review, `/api/internal/sweep`, mid-transaction rollback atomicity, `410` overdue response rejection, and `BR-13` release gate.
3. **Targeted Phase 5.1 Live Security Verification:** `PASS` — isolated temporary accounts/exams/schedules (cleaned up in `finally`) verified live:
   - Pre-submission `GET /api/attempts/[id]` hides `correctOptionId` and `correctOptionSnapshot`.
   - `IMMEDIATE` + `allowAnswerReview=false` omits `questionScores` / `correctOption` across `POST /submit` (`200` and past-grace `410`), `GET /attempts/[id]`, `GET /schedules/[id]`, and `GET /results/[id]` (`breakdown: []`), while owning examiner keeps full breakdown (`200`).
   - `AFTER_SCHEDULE_END` hides `result` (`null`, `resultReleased: false`) before `endTime` across manual `POST /submit`, auto `POST /submit`, `PUT /responses` (`410`), `GET /attempts/[id]`, `GET /schedules/[id]`, and returns `403` on `GET /results/[id]`; releases appropriately after `endTime` while still honoring `allowAnswerReview`.
   - `5` simultaneous `POST /api/attempts/start` calls for one candidate (`maxAttempts: 1`) all resolved cleanly (`201`/`200`), returned 1 shared `attemptId`, created exactly `1` DB `ExamAttempt` row, and `2` concurrent retries post-submission both returned `409`.
   - `5` simultaneous `POST /api/attempts/[attemptId]/submit` calls all returned `200`, `4` flagged `alreadySubmitted: true`, none returned stale `IN_PROGRESS`, and DB `Result` count was strictly `1`.
   - Candidate B and Examiner B received `403` on unauthorized resources (`attempts`, `responses`, `submit`, `schedules`, `results`, `PATCH /questions/[id]`, `exams/[id]`, `flag-review`).
4. **Database Baseline Integrity:** **Preserved (`PASS`)** — both before and after live verification, database row counts remained identical: `users: 6`, `questions: 1`, `exams: 1`, `schedules: 1`, `attempts: 1`, `results: 1`, with all user accounts active and `failedLoginCount: 0, lockedUntil: null`.

## 10.3 Tests Not Performed

- **100-User Load Test (`scripts/load-test.ts`):** **Inspected only; NOT executed** to keep live verification non-destructive against existing demonstration entities (`load-test.ts` targets the first `PUBLISHED` exam and provisions 100 temporary users).
- **Automated Browser / E2E UI Tests:** No Playwright, Cypress, or React Testing Library DOM suite exists in the repository; client UI behaviors (`ExamRunnerClient.tsx` reload auto-recovery, `localStorage` offline replay, fullscreen prompts, keyboard shortcuts) are verified by TypeScript compilation, build checks, and manual walkthrough ([DEMO_RUNBOOK.md](./DEMO_RUNBOOK.md)) rather than headless browser automation.

---

## 11. Known Limitations & Future Enhancements

### 11.1 Known Limitations (Observed in Current Implementation)
1. **In-Memory Rate Limiter (`lib/rate-limit.ts`):** Uses a process-local `Map`; limits reset on server restart and do not share state across horizontally scaled server instances.
2. **External Cron Dependency for Overdue Sweep:** `POST /api/internal/sweep` does not run on an internal daemon; overdue attempt auto-submission and 24h/1h reminder emails depend on an external scheduler (or candidate action triggering lazy finalization in `GET /attempts/[id]`, `PUT /responses`, or `POST /attempts/start`).
3. **In-App Notifications Only:** Notifications (`REMINDER_24H`, `REMINDER_1H`, `EXAM_SCHEDULED`, `RESULT_PUBLISHED`) are persisted only in the `Notification` table for dashboard display; SMTP/email or push delivery is not implemented.
4. **Objective Question Scope Only:** Supports `MCQ` and `TRUE_FALSE` (`QuestionType` enum); subjective/essay grading, code execution, or multi-select partial credit are not supported.
5. **Client-Side Telemetry Only (Not Hardware Proctoring):** Detects browser visibility, window blur, clipboard copy/paste/cut, context menu, and fullscreen exit events passively as informational flags for human review; webcam/audio/screen recording and OS-level lockdown are out of scope.
6. **Direct Auto-Resume Scoped to Same Browser Tab (`sessionStorage`):** Reload recovery relies on `oes_ack_attempt_${attemptId}` in `sessionStorage` so closing and reopening a new tab or logging in from a second device safely routes back through the Lobby confirmation (`takeover=true`).

### 11.2 Future Enhancements
- Replace `lib/rate-limit.ts` with a Redis-backed distributed sliding-window rate limiter for multi-instance deployments.
- Add automated Playwright end-to-end tests covering timer sync, `Cmd+R` active attempt restoration, and offline `localStorage` queue flushing.
- Add transactional email/SMS alerts alongside in-app `Notification` records.
- Extend `QuestionType` and evaluation pipelines to support multi-correct MCQs, numeric range answers, and rubric-based manual grading for descriptive responses.
- Execute `scripts/load-test.ts` inside an isolated staging CI environment with PostgreSQL service containers.
