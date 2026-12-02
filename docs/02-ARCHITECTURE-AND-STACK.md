# 2. System Architecture & Technology Stack

## 2.1 Technology Stack

| Layer | Technology | Version / Configuration (from codebase) |
| :--- | :--- | :--- |
| **Full-Stack Framework** | Next.js (App Router, Turbopack) | `16.4.6` (`cacheComponents: true`, `partialPrefetching: true` in `next.config.ts`) |
| **UI Library** | React & React DOM | `19.3.0` |
| **Language** | TypeScript | `^5` (`strict` compilation, `@/*` path alias) |
| **Styling & Icons** | Tailwind CSS + Lucide React | `4.3.3` (`@tailwindcss/turbopack`), `lucide-react ^1.84.0`, `clsx`, `tailwind-merge` |
| **Data Visualization** | Recharts | `^3.11.3` (Admin & Examiner analytics bar charts) |
| **Database** | PostgreSQL | `16-alpine` via Docker (`docker-compose.yml`, container `oes-postgres`, DB `oes_db`) |
| **ORM & Migrations** | Prisma (`prisma`, `@prisma/client`) | `^6.19.2` with SQL migration `prisma/migrations/20261202155705_init` |
| **Validation** | Zod | `^4.6.7` (`lib/validation.ts`) |
| **Authentication & Crypto** | `jose`, `bcryptjs`, Node `node:crypto` | `jose ^6.2.18` (`HS256` JWT), `bcryptjs ^3.0.3`, `timingSafeEqual` on SHA-256 sweep digests |
| **Testing & Tooling** | Vitest, ESLint, `tsx` | `vitest ^5.1.2`, `eslint ^9` (`eslint-config-next 16.4.6`), `tsx ^4.23.15` |

## 2.2 High-Level Architecture

The application follows a **four-layer monolithic full-stack Next.js architecture** backed by a single ACID-compliant PostgreSQL database:

1. **Edge / Request Proxy Layer (`proxy.ts`):**
   - Intercepts `/api/:path*`, `/admin/:path*`, `/examiner/:path*`, `/candidate/:path*`, `/exam/:path*`, `/login`, and `/register`.
   - Enforces `Origin` host matching CSRF protection on mutating `/api/*` requests (`POST`, `PUT`, `PATCH`, `DELETE`), exempting `/api/internal/*` (which uses header secret auth).
   - Performs cookie JWT signature verification (`verifySessionToken`) to redirect unauthenticated protected page navigations to `/login` and signed-in users away from `/login` / `/register`.
2. **Presentation & Client State Layer (`app/**/page.tsx`, `components/*.tsx`):**
   - Server Components (`app/admin/page.tsx`, `app/examiner/page.tsx`, `app/candidate/page.tsx`, `app/exam/[scheduleId]/page.tsx`, `app/candidate/results/[attemptId]/page.tsx`, `app/results/[attemptId]/page.tsx`) wrap `<Suspense>` around `requirePageUser(allowedRoles)` for SSR role gating.
   - Interactive Client Components (`AdminDashboardClient`, `ExaminerDashboardClient`, `CandidateDashboardClient`, `ExamRunnerClient`, `ScorecardView`, `DashboardShell`, `ToastProvider`) handle UI state, optimistic exam navigation, offline `localStorage` backup (`oes_pending_*`), `sessionStorage` tab acknowledgement (`oes_ack_attempt_*`), and wall-clock `expiresAt` timers.
3. **API & Domain Service Layer (`app/api/**/route.ts`, `lib/*.ts`):**
   - Every protected API validates identity, active status, session revocation (`UserSession.revokedAt === null`), and `30m` inactivity rules via `requireApiUser()` (`lib/auth.ts`).
   - Core domain logic is isolated into pure or transactional modules:
     - `lib/evaluation.ts`: `calculateAttemptExpiry`, `getRemainingSeconds`, `calculateRemainingFromExpiresAt`, `evaluateAttemptResponses`, `validateExamForPublish`, `deterministicShuffle`, `isResultReleasedToCandidate`, `sanitizeResultForCandidate`.
     - `lib/attempt-service.ts`: `startOrResumeAttemptInTx` (row-locked start), `finalizeAttemptInTx` / `finalizeAttemptAndEvaluate` (atomic claim & single `Result` creation).
     - `lib/authorize.ts`: central RBAC policy matrix (`authorize()`).
     - `lib/validation.ts`: Zod input schemas.
     - `lib/rate-limit.ts`: fixed-window in-memory throttler for auth and response saves.
     - `lib/audit.ts`, `lib/logger.ts`, `lib/reminders.ts`: structured JSON error logging, activity audit persistence, and notification reminders.
4. **Persistence Layer (`prisma/schema.prisma`, `lib/db.ts`, PostgreSQL 16):**
   - Singleton `PrismaClient` (`lib/db.ts`) manages connection pooling against PostgreSQL `oes_db`.
   - Integrity enforced at schema level (`@@unique([attemptId, questionId])`, `Result.attemptId @unique`, `@@unique([scheduleId, userId, attemptNumber])`, `@@unique([scheduleId, userId])`) and transaction level (`SELECT ... FOR UPDATE`, atomic `updateMany`).

## 2.3 Architecture Diagram

```mermaid
flowchart TB
    Browser["Candidate / Examiner / Admin Browser"]
    Cron["External Scheduler / Cron"]

    subgraph NextApp["Next.js 16.4.6 Application Server"]
        Proxy["proxy.ts (Origin CSRF & Cookie Gate)"]
        SSR["App Router SSR Pages (requirePageUser)"]
        API["Route Handlers (/api/* + requireApiUser)"]
        Domain["Domain Services (lib/evaluation.ts, lib/attempt-service.ts, lib/auth.ts)"]
        SweepAPI["/api/internal/sweep (x-sweep-secret)"]
    end

    DB[("PostgreSQL 16 (oes_db) via Prisma 6.19.2")]

    Browser -->|"HTTPS / Cookies + JSON"| Proxy
    Cron -->|"POST + x-sweep-secret"| Proxy
    Proxy --> SSR
    Proxy --> API
    Proxy --> SweepAPI
    SSR --> Domain
    API --> Domain
    SweepAPI --> Domain
    Domain -->|"ACID Transactions / Row Locks / Queries"| DB
```

## 2.4 Required Environment Configuration & Security Controls

No hardcoded secret fallbacks exist anywhere in runtime code:

| Variable | Constraint | Purpose |
| :--- | :--- | :--- |
| `DATABASE_URL` | Valid PostgreSQL URI | Used by Prisma Client and migrations (`postgresql://postgres@localhost:5432/oes_db?schema=public`) |
| `AUTH_SECRET` | Required in all envs, `>= 16` chars | HS256 signing and verification key in `lib/session.ts` |
| `SWEEP_SECRET` | Required when calling sweep, `>= 16` chars | Shared bearer/header secret verified via SHA-256 `crypto.timingSafeEqual` in `app/api/internal/sweep/route.ts` |

HTTP security headers configured in `next.config.ts`:
- `X-Content-Type-Options: nosniff`
- `X-Frame-Options: DENY`
- `Referrer-Policy: strict-origin-when-cross-origin`
- `Permissions-Policy: camera=(), microphone=(), geolocation=()`
