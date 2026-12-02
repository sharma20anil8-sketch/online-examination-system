# 4–7. Data Flow Diagrams (DFD) & UML Diagrams

## 4.1 Level 0 Data Flow Diagram (Context Diagram)

```mermaid
flowchart LR
    Admin["Administrator"]
    Examiner["Examiner"]
    Candidate["Candidate"]
    Cron["External Cron Scheduler"]
    OES(("0.0 Online Examination System (OES)"))

    Admin -->|"User CRUD, Policy Settings, Audit Filters"| OES
    OES -->|"KPIs, Live Attempt Monitor, Audit Logs"| Admin

    Examiner -->|"Questions, Exams, Schedules, CSV Cohorts, Flag Reviews"| OES
    OES -->|"Reports, Question Accuracy, Flagged Logs, CSV Export"| Examiner

    Candidate -->|"Credentials, Exam Start, Answers, Review Marks, Telemetry, Submit"| OES
    OES -->|"Questions (No Answer Keys), Synced Timer, Notifications, Filtered Scorecard"| Candidate

    Cron -->|"POST /api/internal/sweep + SWEEP_SECRET"| OES
    OES -->|"Finalized Count & Reminder Summary"| Cron
```

## 4.2 Level 1 Data Flow Diagram (Core Subsystems)

```mermaid
flowchart TB
    Admin["Administrator"]
    Examiner["Examiner"]
    Candidate["Candidate"]
    Cron["Cron Scheduler"]

    P1(("1.0 Auth & RBAC"))
    P2(("2.0 Question & Exam Authoring"))
    P3(("3.0 Scheduling & Eligibility"))
    P4(("4.0 Exam Runner & Response Sync"))
    P5(("5.0 Evaluation & Release Filter"))
    P6(("6.0 Telemetry, Sweep & Reporting"))

    D1[("D1: User / UserSession / SystemSetting")]
    D2[("D2: QuestionCategory / Question / Exam / ExamQuestion")]
    D3[("D3: ExamSchedule / EligibleCandidate / Notification")]
    D4[("D4: ExamAttempt / CandidateResponse")]
    D5[("D5: Result")]
    D6[("D6: ActivityLog")]

    Admin -->|"Manage users & policy"| P1
    Admin -->|"Query monitor & audit logs"| P6
    P1 <--> D1
    P1 -->|"LOGIN / USER events"| D6

    Examiner -->|"Manage questions & exams"| P2
    P2 <--> D2
    P2 -->|"EXAM_PUBLISHED / CLONED"| D6

    Examiner -->|"Create/update schedule & reattempts"| P3
    P3 <--> D3
    P3 -->|"SCHEDULE / REATTEMPT events"| D6

    Candidate -->|"Login / Register"| P1
    Candidate -->|"Start, Load, Save Answers, Telemetry, Submit"| P4
    P3 -->|"Verify eligibility & window"| P4
    D2 -->|"Sanitized questions (no keys)"| P4
    P4 <--> D4
    P4 -->|"Telemetry & EXAM_STARTED"| D6

    P4 -->|"Submit / Expiry Trigger"| P5
    Cron -->|"Overdue Sweep"| P6
    P6 -->|"Finalize Overdue"| P5
    D2 -->|"Answer snapshots & rules"| P5
    D4 -->|"Candidate responses"| P5
    P5 -->|"Atomic Result"| D5
    P5 -->|"RESULT_PUBLISHED notification"| D3
    P5 -->|"Sanitized Result / Scorecard"| Candidate

    P6 <--> D6
    D4 --> P6
    D5 --> P6
    P6 -->|"Analytics, CSV, Flag Reviews"| Examiner
```

## 5. UML Use-Case Diagram

```mermaid
flowchart LR
    subgraph Actors
        Admin(["Administrator"])
        Examiner(["Examiner"])
        Candidate(["Candidate"])
        Scheduler(["System Sweep Cron"])
    end

    subgraph System["Online Examination System Boundary"]
        UC_Auth["Sign In / Logout"]
        UC_Reg["Self-Register (Policy Controlled)"]
        UC_Users["Manage Users, Roles & Lockouts"]
        UC_Policy["Configure Registration Policy"]
        UC_Audit["Monitor Live Attempts & Audit Logs"]
        UC_QB["Manage Question Bank & Categories"]
        UC_Exam["Author, Validate, Publish & Clone Exams"]
        UC_Sched["Schedule Exams, Upload CSV & Grant Re-attempt"]
        UC_Reports["View Analytics, Export CSV & Review Flagged Attempts"]
        UC_Lobby["Inspect Exam Lobby & Instructions"]
        UC_Take["Attempt Timed Exam & Save / Mark Answers"]
        UC_Score["View Released Scorecard & PDF Print"]
        UC_Sweep["Auto-Submit Overdue Attempts & Send Reminders"]
    end

    Admin --- UC_Auth
    Admin --- UC_Users
    Admin --- UC_Policy
    Admin --- UC_Audit

    Examiner --- UC_Auth
    Examiner --- UC_QB
    Examiner --- UC_Exam
    Examiner --- UC_Sched
    Examiner --- UC_Reports

    Candidate --- UC_Auth
    Candidate --- UC_Reg
    Candidate --- UC_Lobby
    Candidate --- UC_Take
    Candidate --- UC_Score

    Scheduler --- UC_Sweep
```

## 6. UML Activity Diagram — Examination Workflow

```mermaid
flowchart TD
    Start(["Candidate Opens /exam/scheduleId"]) --> FetchSched["GET /api/schedules/scheduleId"]
    FetchSched --> HasAck{"Active IN_PROGRESS Attempt AND Tab Ack in sessionStorage?"}

    HasAck -->|"Yes (Page Refresh)"| VerifyServer["GET /api/attempts/attemptId (No auto-takeover)"]
    VerifyServer --> StillActive{"status == IN_PROGRESS AND NOT sessionMoved?"}
    StillActive -->|"Yes"| RestoreState["Restore Answers, localStorage Queue, Index & expiresAt Timer"]
    StillActive -->|"No / Expired"| CheckExpired{"status != IN_PROGRESS?"}
    CheckExpired -->|"Yes"| RedirectResult["Redirect to /candidate/results/attemptId"]
    CheckExpired -->|"No (sessionMoved)"| ShowLobby

    HasAck -->|"No"| ShowLobby["Render Lobby & Instructions Checklist"]
    ShowLobby --> TickAck["Candidate Ticks Acknowledgement & Clicks Start/Resume"]
    TickAck --> StartTx["POST /api/attempts/start (FOR UPDATE Lock on EligibleCandidate)"]
    StartTx --> LoadAttempt["Load Shuffled Questions & Sync Timer"]
    RestoreState --> RunningLoop
    LoadAttempt --> RunningLoop

    subgraph RunningLoop["Active Examination Loop"]
        Countdown["1s Wall-Clock Tick: expiresAt - (nowMs + clockOffset)"]
        ServerSync["30s Sync Poll: GET /api/attempts/attemptId"]
        SaveAns["Select Option / Mark for Review -> PUT /responses (clientSeq)"]
        SaveFail{"Network Failure?"}
        QueueLocal["Queue in localStorage (oes_pending_attemptId) & Retry every 4s"]
        Signals["Log TAB_SWITCH / COPY_PASTE / FULLSCREEN_EXIT -> POST /events"]

        SaveAns --> SaveFail
        SaveFail -->|"Yes"| QueueLocal
        SaveFail -->|"No"| Countdown
    end

    Countdown -->|"remainingSeconds <= 0"| AutoSub["Auto-Submit: POST /submit { auto: true }"]
    SaveAns -->|"Server 410 Past Deadline"| AutoSub
    RunningLoop -->|"Candidate Confirms Submit"| ManualSub["Manual Submit: POST /submit { auto: false }"]

    AutoSub --> AtomicEval["finalizeAttemptInTx (Atomic Claim + Evaluate + Result.upsert)"]
    ManualSub --> AtomicEval
    AtomicEval --> ClearAck["Clear sessionStorage Tab Ack"]
    ClearAck --> FilterCheck["Filter Payload via resultRelease & allowAnswerReview"]
    FilterCheck --> RedirectResult
```

## 7. UML Sequence Diagram — Submission & Evaluation

```mermaid
sequenceDiagram
    autonumber
    actor C as Candidate Browser
    participant R as POST /api/attempts/[attemptId]/submit
    participant A as lib/auth (requireApiUser)
    participant S as lib/attempt-service (finalizeAttemptInTx)
    participant DB as PostgreSQL (oes_db)
    participant E as lib/evaluation (sanitizeResultForCandidate)

    C->>R: POST { auto: false | true } + oes_session cookie
    R->>A: requireApiUser([CANDIDATE])
    A->>DB: Verify UserSession (not revoked, active, valid)
    DB-->>A: Authenticated Candidate User
    R->>DB: Fetch attempt + schedule.endTime + exam (resultRelease, allowAnswerReview)
    R->>R: Verify ownership (userId) and grace window (expiresAt + 5000ms)

    R->>S: finalizeAttemptAndEvaluate(attemptId, SUBMITTED | AUTO_SUBMITTED)
    S->>DB: BEGIN TRANSACTION + fetch attempt, examQuestions, responses
    S->>DB: UPDATE ExamAttempt SET status='EVALUATED', isAutoSubmitted=... WHERE id=? AND status='IN_PROGRESS'

    alt Claimed Row (claimed.count == 1)
        S->>S: evaluateAttemptResponses(...) (OFF / PER_QUESTION / UNIFORM + floor)
        S->>DB: INSERT/UPSERT Result (unique attemptId) + ActivityLog + Notification
        DB-->>S: COMMIT -> persisted Result
    else Concurrent Loss (claimed.count == 0)
        S->>DB: Re-fetch current ExamAttempt (status, isAutoSubmitted) + existing Result
        DB-->>S: COMMIT -> alreadySubmitted: true, latest status & single Result
    end

    S-->>R: { alreadySubmitted, status, result }
    R->>E: sanitizeResultForCandidate(result, { resultRelease, scheduleEndTime, allowAnswerReview })

    alt AFTER_SCHEDULE_END and now < endTime
        E-->>R: null (resultReleased: false)
    else Released & allowAnswerReview == false
        E-->>R: Summary Result (questionScores stripped, zero correctOptionId)
    else Released & allowAnswerReview == true
        E-->>R: Full Result
    end

    alt !isAuto && pastGrace
        R-->>C: 410 Gone { timeExpired: true, status, resultReleased, result }
    else Normal or Auto Submit
        R-->>C: 200 OK { attemptId, status, alreadySubmitted, resultReleased, result }
    end
```
