# 3. Database Design & ER Diagram

The database is modeled in `prisma/schema.prisma` targeting **PostgreSQL 16** (`oes_db`) with **14 models** and **11 enums**. Initial DDL is stored in `prisma/migrations/20261202155705_init/migration.sql`.

## 3.1 Entity-Relationship Diagram

```mermaid
erDiagram
    User ||--o{ UserSession : "has sessions"
    User ||--o{ Question : "authors questions"
    User ||--o{ Exam : "authors exams"
    User ||--o{ ExamSchedule : "creates schedules"
    User ||--o{ EligibleCandidate : "eligible for"
    User ||--o{ ExamAttempt : "takes attempts"
    User ||--o{ ActivityLog : "generates logs"
    User ||--o{ Notification : "receives"

    QuestionCategory ||--o{ Question : "categorizes"
    Question ||--o{ ExamQuestion : "included in"
    Question ||--o{ CandidateResponse : "answered in"

    Exam ||--o{ ExamQuestion : "contains ordered"
    Exam ||--o{ ExamSchedule : "scheduled in"

    ExamSchedule ||--o{ EligibleCandidate : "assigns"
    ExamSchedule ||--o{ ExamAttempt : "hosts"

    ExamAttempt ||--o{ CandidateResponse : "stores answers"
    ExamAttempt ||--o| Result : "produces single"
    ExamAttempt ||--o{ ActivityLog : "records events"

    User {
        string id PK
        string name
        string email UK
        string passwordHash
        Role role
        boolean isActive
        int failedLoginCount
        datetime lockedUntil
    }

    UserSession {
        string id PK
        string userId FK
        datetime lastActiveAt
        datetime expiresAt
        datetime revokedAt
    }

    SystemSetting {
        string key PK
        string value
    }

    QuestionCategory {
        string id PK
        string name
        string subject
        string topic
    }

    Question {
        string id PK
        string categoryId FK
        string createdById FK
        string statement
        QuestionType type
        json options
        string correctOptionId
        Difficulty difficulty
        float marks
        float negativeMarks
        boolean isArchived
    }

    Exam {
        string id PK
        string createdById FK
        string title
        string subject
        int durationMinutes
        float totalMarks
        float passMarks
        NegativeMarkingMode negativeMarkingMode
        ResultReleaseMode resultRelease
        boolean allowAnswerReview
        boolean shuffleQuestions
        boolean shuffleOptions
        boolean requireFullscreen
        ExamStatus status
    }

    ExamQuestion {
        string id PK
        string examId FK
        string questionId FK
        int orderIndex
        float marksOverride
        string statementSnapshot
        json optionsSnapshot
        string correctOptionSnapshot
    }

    ExamSchedule {
        string id PK
        string examId FK
        string createdById FK
        string title
        datetime startTime
        datetime endTime
        ScheduleStatus status
    }

    EligibleCandidate {
        string id PK
        string scheduleId FK
        string userId FK
        int maxAttempts
    }

    ExamAttempt {
        string id PK
        string scheduleId FK
        string userId FK
        int attemptNumber
        AttemptStatus status
        boolean isAutoSubmitted
        datetime startedAt
        datetime expiresAt
        datetime submittedAt
        int lastViewedQuestionIndex
        string activeSessionId
        boolean isFlagged
        FlagReviewStatus flagStatus
    }

    CandidateResponse {
        string id PK
        string attemptId FK
        string questionId FK
        string selectedOptionId
        boolean markedForReview
        int clientSeq
        datetime answeredAt
    }

    Result {
        string id PK
        string attemptId FK
        float totalMarks
        float obtainedMarks
        float percentage
        int correctCount
        int incorrectCount
        int unansweredCount
        boolean passed
        json questionScores
        datetime evaluatedAt
    }

    ActivityLog {
        string id PK
        string attemptId FK
        string userId FK
        ActivityEventType eventType
        json details
        datetime clientTime
        datetime createdAt
    }

    Notification {
        string id PK
        string userId FK
        string scheduleId
        string title
        string message
        NotificationType type
        boolean isRead
        string link
    }
```

## 3.2 Schema Models & Integrity Constraints

| Model | Unique Constraints | Key Indexes | Delete Behavior |
| :--- | :--- | :--- | :--- |
| `User` | `email` | `[role, isActive]` | Parent referenced with `Restrict` or `Cascade` depending on child sensitivity |
| `UserSession` | `id` (PK) | `[userId, revokedAt]` | `Cascade` on `User` delete |
| `SystemSetting` | `key` (PK) | — | Standalone key/value settings (`allowCandidateSelfRegistration`) |
| `QuestionCategory` | `[subject, topic]` | `[subject]` | `Restrict` on `Question` |
| `Question` | `id` (PK) | `[categoryId]`, `[createdById]`, `[difficulty, type, isArchived]` | `Restrict` on `ExamQuestion` and `CandidateResponse` (uses `isArchived` soft delete) |
| `Exam` | `id` (PK) | `[createdById]`, `[status, subject]` | `Cascade` to `ExamQuestion`; `Restrict` from `ExamSchedule` |
| `ExamQuestion` | `[examId, questionId]`, `[examId, orderIndex]` | `[examId, orderIndex]`, `[questionId]` | Snapshots question text, options, and correct option per exam |
| `ExamSchedule` | `id` (PK) | `[examId]`, `[createdById]`, `[status, startTime, endTime]` | `Cascade` to `EligibleCandidate`; `Restrict` from `ExamAttempt` |
| `EligibleCandidate` | `[scheduleId, userId]` | `[userId]`, `[scheduleId]` | Row locked `FOR UPDATE` during `startOrResumeAttemptInTx` |
| `ExamAttempt` | `[scheduleId, userId, attemptNumber]` | `[userId]`, `[scheduleId, status]`, `[status, expiresAt]` | `Cascade` to `CandidateResponse` and `Result` |
| `CandidateResponse` | `[attemptId, questionId]` | `[attemptId]`, `[questionId]` | Stores monotonic `clientSeq` and `markedForReview` |
| `Result` | `attemptId` (`@unique`) | `[evaluatedAt]` | Guarantees at most **one** persisted Result per attempt |
| `ActivityLog` | `id` (PK) | `[attemptId, createdAt]`, `[userId, createdAt]`, `[eventType, createdAt]` | `SetNull` on `User`/`ExamAttempt` delete to preserve audit trail |
| `Notification` | `id` (PK) | `[userId, isRead, createdAt]`, `[userId, scheduleId, type]` | `Cascade` on `User` delete |

## 3.3 Enumerations

- `Role`: `ADMIN`, `EXAMINER`, `CANDIDATE`
- `QuestionType`: `MCQ`, `TRUE_FALSE`
- `Difficulty`: `EASY`, `MEDIUM`, `HARD`
- `ExamStatus`: `DRAFT`, `PUBLISHED`, `CANCELLED`
- `NegativeMarkingMode`: `OFF`, `PER_QUESTION`, `UNIFORM`
- `ResultReleaseMode`: `IMMEDIATE`, `AFTER_SCHEDULE_END`
- `ScheduleStatus`: `SCHEDULED`, `ONGOING`, `COMPLETED`, `CANCELLED`
- `AttemptStatus`: `IN_PROGRESS`, `SUBMITTED`, `AUTO_SUBMITTED`, `EVALUATED` *(Note: `finalizeAttemptInTx` sets `status = EVALUATED` and tracks automatic submission with `isAutoSubmitted = true`, returning `AUTO_SUBMITTED` in API DTOs when `isAutoSubmitted` is true.)*
- `FlagReviewStatus`: `PENDING`, `REVIEWED`, `DISMISSED`, `ESCALATED`
- `ActivityEventType`: `LOGIN_SUCCESS`, `LOGIN_FAILED`, `LOGOUT`, `TAB_SWITCH`, `PAGE_LEAVE`, `COPY_PASTE`, `RIGHT_CLICK`, `FULLSCREEN_EXIT`, `FULLSCREEN_BLOCKED`, `EXAM_STARTED`, `EXAM_SUBMITTED`, `EXAM_AUTO_SUBMITTED`, `REATTEMPT_GRANTED`, `USER_CREATED`, `USER_UPDATED`, `EXAM_PUBLISHED`, `EXAM_CLONED`, `SCHEDULE_CREATED`, `SCHEDULE_UPDATED`, `POLICY_UPDATED`, `FLAG_REVIEWED`, `RESULT_ACCESSED`
- `NotificationType`: `EXAM_SCHEDULED`, `SCHEDULE_UPDATED`, `EXAM_CANCELLED`, `REMINDER_24H`, `REMINDER_1H`, `RESULT_PUBLISHED`, `REATTEMPT_GRANTED`, `SYSTEM`
