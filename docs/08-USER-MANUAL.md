# 12. User Manual

## 12.1 Local Setup & Installation

### Prerequisites
- **Node.js:** v20+ / v22+ (tested locally on Node `v26.13.1`; CI uses Node `22`)
- **Docker** (for PostgreSQL `16-alpine` via `docker-compose.yml`) or local PostgreSQL `16`

### Setup Steps
1. **Configure environment variables:**
   Copy `.env.example` to `.env` in `/Users/anilsharma/Desktop/Se project 2`:
   ```bash
   cp .env.example .env
   ```
   Ensure all three required variables are configured (no default secret fallbacks exist):
   - `DATABASE_URL="postgresql://postgres@localhost:5432/oes_db?schema=public"`
   - `AUTH_SECRET="<at least 16 characters; 32+ random chars recommended>"`
   - `SWEEP_SECRET="<at least 16 characters; 32+ random chars recommended>"`

2. **Start PostgreSQL 16 (Docker):**
   ```bash
   docker compose up -d
   ```

3. **Install dependencies, apply migrations/schema, and seed demo data:**
   ```bash
   npm install
   npx prisma migrate deploy
   npm run db:seed
   ```
   *(If initializing from scratch without applying migration history, `npx prisma db push` may be used instead; `db:seed` automatically skips if users already exist.)*

4. **Start the application:**
   ```bash
   npm run dev
   ```
   Open [http://localhost:3000](http://localhost:3000).

## 12.2 Demo Login Credentials

Seeded by [prisma/seed.ts](../prisma/seed.ts) (all accounts use password `Password123!`, also shown as quick-fill helpers on `/login`):

| Role | Email | Portal Route |
| :--- | :--- | :--- |
| **Administrator** | `admin@oes.edu` | `/admin` |
| **Examiner** | `examiner@oes.edu` | `/examiner` |
| **Candidate (Alice)** | `alice@oes.edu` | `/candidate` |
| **Candidate (Bob)** | `bob@oes.edu` | `/candidate` |
| **Candidate (Clara)** | `clara@oes.edu` | `/candidate` |

## 12.3 Role Workflows

### Administrator (`/admin`)
1. Sign in with `admin@oes.edu`.
2. **Overview:** View platform KPIs, role distribution chart, active `IN_PROGRESS` attempts (auto-refreshes every 15s), and filter system audit logs by user, event type, or date range.
3. **User Management:** Create accounts (`ADMIN`, `EXAMINER`, `CANDIDATE`), filter/search users, reset passwords, unlock locked accounts by toggling activation, or deactivate accounts (immediately revoking sessions).
4. **Policies:** Toggle **Allow Candidate Self-Registration** on/off for `/register`.

### Examiner (`/examiner`)
1. Sign in with `examiner@oes.edu`.
2. **Question Bank:** Create categories (subject + topic), create MCQ (2–6 options) or True/False questions with marks and negative marks, preview live candidate rendering, search/filter, edit, or archive-delete questions.
3. **Exams:** Assemble questions into an exam, configure duration, total/pass marks, negative marking mode (`OFF`, `PER_QUESTION`, `UNIFORM`, `allowNegativeTotal`), `resultRelease` (`IMMEDIATE` or `AFTER_SCHEDULE_END`), `allowAnswerReview`, shuffling, and fullscreen mode. Click **Publish** to run `validateExamForPublish`; clone existing exams to create editable `DRAFT` variants.
4. **Scheduling:** Pick a published exam, set start/end window, assign candidates via checkboxes or CSV upload (`email\nalice@oes.edu`), extend deadlines if needed, or click **Grant Re-attempt** (`maxAttempts + 1`) for specific students.
5. **Reports & Integrity:** Inspect exam averages, pass rates, question-level accuracy charts, download CSV reports, and review flagged attempts (`REVIEWED`, `DISMISSED`, `ESCALATED` with review notes).

### Candidate (`/candidate`)
1. Sign in with `alice@oes.edu` (or register at `/register` when enabled).
2. **My Exams:** View **Live & Available** and **Upcoming** scheduled exams; check the Notifications bell for schedule/reminder alerts.
3. **Exam Runner (`/exam/[scheduleId]`):** Review exam instructions in the Lobby, tick the acknowledgement checkbox, and click **Enter Fullscreen & Start Exam** (or **Start Without Fullscreen** if optional).
   - Use navigation buttons, palette numbers, or keyboard shortcuts (`N` next, `P` previous, `M` mark review, `1`–`6` select option, `?` help).
   - Refreshing the browser tab automatically restores the active attempt, saved answers, and wall-clock `expiresAt` timer directly after server verification.
   - Click **Submit Exam** (or wait for auto-submit at `00:00`) to finalize evaluation.
4. **Results (`/candidate/results/[attemptId]`):** View official summary scorecard and **Download / Print PDF** (released immediately or after schedule close per `resultRelease`; question-by-question answers appear only when `allowAnswerReview` is enabled).

## 12.4 Operational Troubleshooting

- **Missing `AUTH_SECRET` / `SWEEP_SECRET` error:** Both variables must be set and at least `16` characters in `.env` (or process environment).
- **Locked account after 5 wrong passwords:** Wait `15` minutes or have an Administrator open **User Management** and re-activate the user to reset `failedLoginCount` and `lockedUntil`.
- **Database connection refused (`503` on `/api/health`):** Verify Docker Postgres container is running (`docker compose ps` / `docker compose up -d`) and `DATABASE_URL` matches `oes_db`.
- **Scheduled sweep endpoint:** Configure cron to send `POST /api/internal/sweep` every minute with header `x-sweep-secret: $SWEEP_SECRET`.
