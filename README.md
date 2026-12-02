# Online Examination System (OES)

A full-stack, role-based web platform for managing the complete academic examination lifecycle: user management, question bank authoring, exam configuration and scheduling, server-timed distraction-free exam delivery, automatic evaluation, scorecards, malpractice signal logging, and analytics reports.

## Tech Stack

- **Framework:** Next.js 16 (App Router, TypeScript, React 19)
- **Styling & UI:** Tailwind CSS, Lucide React, Recharts
- **Database & ORM:** PostgreSQL 16 + Prisma ORM
- **Validation & Auth:** Zod, `bcryptjs`, `jose` (HTTP-only signed session cookies + server-side RBAC)
- **Testing:** Vitest + API integration & 100-candidate concurrency load scripts

## Core Features Implemented

- **Authentication & RBAC (`F1`):** Secure login, policy-toggled candidate self-registration (`/register`), Admin user creation/role management/activation, and server-side route & API authorization (`ADMIN`, `EXAMINER`, `CANDIDATE`).
- **Question Bank (`F2`):** Categorized MCQ & True/False questions with difficulty, marks, negative marks, search, multi-filter, edit, and archive-safe delete.
- **Exam Builder & Validation (`F3`):** Select questions from the bank, configure duration, pass marks, negative marking, and instructions with strict pre-publish validation.
- **Scheduling & Re-attempts (`F4`):** Availability windows, eligible candidate assignment, cancellation/updates, automatic in-app notifications, and examiner-granted re-attempts. Questions remain locked until start time and active attempt creation.
- **Distraction-Free Exam Runner (`F5`–`F7`, `F10`):** Question navigation palette (answered, unanswered, marked-for-review), server-enforced countdown timer, incremental answer saving with offline retry queue, reload recovery, idempotent auto/manual submission, optional fullscreen mode, and informational malpractice event logging (`TAB_SWITCH`, `PAGE_LEAVE`, `COPY_PASTE`, `FULLSCREEN_EXIT`).
- **Auto-Evaluation, Scorecards & Reports (`F8`, `F9`, `F11`):** Transactional scoring with negative marking, accessible scorecards (`/candidate/results/[attemptId]`), Admin live attempt monitor & audit logs, and Examiner exam-wise, question-wise, and flagged-activity analytics.

## Getting Started

1. **Configure environment variables:**
   Copy `.env.example` to `.env` and set all required variables (no hardcoded secret fallbacks exist in development or production):
   - `DATABASE_URL`: PostgreSQL connection string (e.g. `postgresql://postgres@localhost:5432/oes_db?schema=public`).
   - `AUTH_SECRET`: Session signing secret (minimum 16 characters; 32+ random characters recommended).
   - `SWEEP_SECRET`: Internal timer/reminder sweep secret for `POST /api/internal/sweep` (minimum 16 characters).

2. **Install dependencies & push schema:**
   ```bash
   npm install
   npx prisma db push
   npm run db:seed
   ```

3. **Run the application:**
   ```bash
   npm run dev
   ```
   Open [http://localhost:3000](http://localhost:3000).

## Seeded Demo Accounts

All seeded demo accounts use password `Password123!`:

| Role | Email |
| --- | --- |
| **Administrator** | `admin@oes.edu` |
| **Examiner** | `examiner@oes.edu` |
| **Candidate** | `alice@oes.edu`, `bob@oes.edu`, `clara@oes.edu` |

## Verification & Testing

- **Unit tests (evaluation, timer, validation, session JWT, authorization matrix):** `npm test`
- **Typecheck & Lint:** `npx tsc --noEmit` and `npm run lint`
- **Production build:** `npm run build`
- **End-to-end API, RBAC, rollback & sweep verification** (against running server):
  ```bash
  BASE_URL=http://127.0.0.1:3000 npx tsx scripts/verify-api.ts
  ```
- **100-concurrent-candidate load & idempotency test** (against running server):
  ```bash
  BASE_URL=http://127.0.0.1:3000 npx tsx scripts/load-test.ts
  ```
- **Local Docker PostgreSQL & Demo Runbook:** See [docker-compose.yml](docker-compose.yml) and [docs/DEMO_RUNBOOK.md](docs/DEMO_RUNBOOK.md).
