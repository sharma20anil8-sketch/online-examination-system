# OES Deployment Runbook & Demo Script

## 1. Local Setup (Fresh Clone)

### Option A: Docker PostgreSQL
```bash
cp .env.example .env
docker compose up -d
npm install
npx prisma db push
npm run db:seed
npm run dev
```

### Option B: Local Homebrew PostgreSQL 16 (macOS)
```bash
/opt/homebrew/opt/postgresql@16/bin/pg_ctl -D /opt/homebrew/var/postgresql@16 -l /opt/homebrew/var/postgresql@16/logfile start
cp .env.example .env
createdb -h localhost -U postgres oes_db
npm install
npx prisma db push
npm run db:seed
npm run dev
```

## 2. Production Deployment & Operations

1. **Required Environment Variables:**
   - `DATABASE_URL`: PostgreSQL connection string (pooled for serverless, direct for schema push/migrations).
   - `AUTH_SECRET`: 32+ char random secret for JWT session cookies.
   - `SWEEP_SECRET`: 32+ char random secret for `POST /api/internal/sweep`.
2. **Initial Admin Seed (Production):**
   - Never seed demo candidates in production; create only the initial Admin user and rotate credentials immediately.
3. **Cron / Sweep Job:**
   - Schedule `POST /api/internal/sweep` every minute with header `x-sweep-secret: $SWEEP_SECRET` to finalize overdue `IN_PROGRESS` attempts and dispatch 24h / 1h reminders.
4. **Health Check:**
   - Monitor `GET /api/health` (`200` with `{"status":"ok","db":"connected"}`).
5. **Backup & Restore:**
   ```bash
   # Backup
   pg_dump -h localhost -U postgres -Fc oes_db > oes_backup.dump
   # Restore
   pg_restore -h localhost -U postgres -d oes_db --clean --if-exists oes_backup.dump
   ```

## 3. Scripted Demo Walkthrough (M7)

Seeded accounts (password: `Password123!`):
- **Admin:** `admin@oes.edu`
- **Examiner:** `examiner@oes.edu`
- **Candidates:** `alice@oes.edu`, `bob@oes.edu`, `clara@oes.edu`

### Part 1 — Administrator (`admin@oes.edu`)
1. Log in on `/login`.
2. Show the **Platform Monitor** KPI cards, charts, 15s auto-refresh indicator, and **System Activity Logs**.
3. Open **User Management**, create a new candidate account (or toggle self-registration in **Policies & Links**).
4. Log out.

### Part 2 — Examiner (`examiner@oes.edu`)
1. Log in and open **Question Bank**; show search/filters, pagination, and **Live Candidate Preview** while creating a question.
2. Open **Exams**, create/edit an exam, demonstrate pre-publish validation, and publish.
3. Open **Scheduling**, schedule the exam (including CSV email upload), and show **Grant Re-attempt**.
4. Log out.

### Part 3 — Candidate (`alice@oes.edu`)
1. Log in and view **Live & Available Exams** + notifications bell.
2. Open the exam lobby for `CS-201 Midterm`, tick acknowledgment, and start the exam.
3. Answer questions, mark one for review, refresh the page (`Cmd+R`) to prove saved answers and server timer persist.
4. Trigger a focus/tab change to demonstrate neutral warning banner + logging.
5. Open the Submit confirmation modal and submit; review the **Official Evaluation Scorecard** and **Download / Print PDF**.

### Part 4 — Examiner Review (`examiner@oes.edu`)
1. Open **Reports & Integrity**, inspect updated averages, question-wise accuracy, CSV export, and **Flagged Attempts Review Queue**.
2. Add a review note and mark the flagged attempt as `REVIEWED` (confirming scores are unchanged).
