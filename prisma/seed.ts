import bcrypt from "bcryptjs";
import { PrismaClient, Role, QuestionType, Difficulty, ExamStatus, ScheduleStatus, AttemptStatus, ActivityEventType, NotificationType } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const existingUsers = await prisma.user.count();
  if (existingUsers > 0) {
    console.log("Database already seeded. Skipping duplicate seed.");
    return;
  }

  const passwordHash = await bcrypt.hash("Password123!", 10);

  await prisma.systemSetting.upsert({
    where: { key: "allowCandidateSelfRegistration" },
    update: {},
    create: { key: "allowCandidateSelfRegistration", value: "true" },
  });

  const admin = await prisma.user.create({
    data: {
      name: "Dr. Evelyn Carter",
      email: "admin@oes.edu",
      passwordHash,
      role: Role.ADMIN,
      isActive: true,
    },
  });

  const examiner = await prisma.user.create({
    data: {
      name: "Prof. Marcus Vance",
      email: "examiner@oes.edu",
      passwordHash,
      role: Role.EXAMINER,
      isActive: true,
    },
  });

  const alice = await prisma.user.create({
    data: {
      name: "Alice Johnson",
      email: "alice@oes.edu",
      passwordHash,
      role: Role.CANDIDATE,
      isActive: true,
    },
  });

  const bob = await prisma.user.create({
    data: {
      name: "Bob Martinez",
      email: "bob@oes.edu",
      passwordHash,
      role: Role.CANDIDATE,
      isActive: true,
    },
  });

  const clara = await prisma.user.create({
    data: {
      name: "Clara Patel",
      email: "clara@oes.edu",
      passwordHash,
      role: Role.CANDIDATE,
      isActive: true,
    },
  });

  const catDSA = await prisma.questionCategory.create({
    data: {
      name: "Data Structures & Algorithms",
      subject: "Computer Science",
      topic: "Trees & Graphs",
      description: "Asymptotic analysis, trees, heaps, and graph traversal algorithms.",
    },
  });

  const catDBMS = await prisma.questionCategory.create({
    data: {
      name: "Database Management Systems",
      subject: "Computer Science",
      topic: "Normalization & Transactions",
      description: "Relational model, ACID properties, indexing, and SQL queries.",
    },
  });

  const catOS = await prisma.questionCategory.create({
    data: {
      name: "Operating Systems",
      subject: "Computer Science",
      topic: "Processes & Memory",
      description: "CPU scheduling, deadlocks, virtual memory, and synchronization.",
    },
  });

  const q1 = await prisma.question.create({
    data: {
      categoryId: catDSA.id,
      createdById: examiner.id,
      statement: "What is the worst-case time complexity of searching for an element in a balanced Binary Search Tree (AVL tree) with n nodes?",
      type: QuestionType.MCQ,
      options: [
        { id: "a", text: "O(1)" },
        { id: "b", text: "O(log n)" },
        { id: "c", text: "O(n)" },
        { id: "d", text: "O(n log n)" },
      ],
      correctOptionId: "b",
      difficulty: Difficulty.EASY,
      marks: 2,
      negativeMarks: 0.5,
    },
  });

  const q2 = await prisma.question.create({
    data: {
      categoryId: catDSA.id,
      createdById: examiner.id,
      statement: "Which graph traversal algorithm uses a FIFO queue to explore vertices level by level?",
      type: QuestionType.MCQ,
      options: [
        { id: "a", text: "Depth-First Search (DFS)" },
        { id: "b", text: "Breadth-First Search (BFS)" },
        { id: "c", text: "Dijkstra's Algorithm" },
        { id: "d", text: "Kruskal's Algorithm" },
      ],
      correctOptionId: "b",
      difficulty: Difficulty.EASY,
      marks: 2,
      negativeMarks: 0.5,
    },
  });

  const q3 = await prisma.question.create({
    data: {
      categoryId: catDSA.id,
      createdById: examiner.id,
      statement: "Dijkstra's shortest path algorithm always produces correct shortest paths even when the graph contains negative-weight edges.",
      type: QuestionType.TRUE_FALSE,
      options: [
        { id: "true", text: "True" },
        { id: "false", text: "False" },
      ],
      correctOptionId: "false",
      difficulty: Difficulty.MEDIUM,
      marks: 2,
      negativeMarks: 0.5,
    },
  });

  const q4 = await prisma.question.create({
    data: {
      categoryId: catDBMS.id,
      createdById: examiner.id,
      statement: "Which ACID property guarantees that once a transaction is committed, its changes survive subsequent system crashes?",
      type: QuestionType.MCQ,
      options: [
        { id: "a", text: "Atomicity" },
        { id: "b", text: "Consistency" },
        { id: "c", text: "Isolation" },
        { id: "d", text: "Durability" },
      ],
      correctOptionId: "d",
      difficulty: Difficulty.EASY,
      marks: 4,
      negativeMarks: 1,
    },
  });

  const q5 = await prisma.question.create({
    data: {
      categoryId: catDBMS.id,
      createdById: examiner.id,
      statement: "A B+ Tree index stores actual data pointers or records only at the leaf nodes, making range queries efficient.",
      type: QuestionType.TRUE_FALSE,
      options: [
        { id: "true", text: "True" },
        { id: "false", text: "False" },
      ],
      correctOptionId: "true",
      difficulty: Difficulty.MEDIUM,
      marks: 4,
      negativeMarks: 1,
    },
  });

  const q6 = await prisma.question.create({
    data: {
      categoryId: catOS.id,
      createdById: examiner.id,
      statement: "Which of the following is NOT one of the four Coffman conditions required for a deadlock to occur?",
      type: QuestionType.MCQ,
      options: [
        { id: "a", text: "Mutual Exclusion" },
        { id: "b", text: "Hold and Wait" },
        { id: "c", text: "Preemption" },
        { id: "d", text: "Circular Wait" },
      ],
      correctOptionId: "c",
      difficulty: Difficulty.MEDIUM,
      marks: 2,
      negativeMarks: 0.5,
    },
  });

  const q7 = await prisma.question.create({
    data: {
      categoryId: catOS.id,
      createdById: examiner.id,
      statement: "Thrashing occurs when a system spends more time paging memory between RAM and disk than executing instructions.",
      type: QuestionType.TRUE_FALSE,
      options: [
        { id: "true", text: "True" },
        { id: "false", text: "False" },
      ],
      correctOptionId: "true",
      difficulty: Difficulty.EASY,
      marks: 2,
      negativeMarks: 0.5,
    },
  });

  const q8 = await prisma.question.create({
    data: {
      categoryId: catOS.id,
      createdById: examiner.id,
      statement: "Which CPU scheduling algorithm minimizes average waiting time for a known set of burst times when all processes arrive simultaneously?",
      type: QuestionType.MCQ,
      options: [
        { id: "a", text: "First-Come, First-Served (FCFS)" },
        { id: "b", text: "Shortest Job First (SJF)" },
        { id: "c", text: "Round Robin (RR)" },
        { id: "d", text: "Priority Inversion" },
      ],
      correctOptionId: "b",
      difficulty: Difficulty.MEDIUM,
      marks: 2,
      negativeMarks: 0.5,
    },
  });

  const q9 = await prisma.question.create({
    data: {
      categoryId: catOS.id,
      createdById: examiner.id,
      statement: "A binary semaphore can only take values 0 and 1, making it functionally similar to a mutex for mutual exclusion.",
      type: QuestionType.TRUE_FALSE,
      options: [
        { id: "true", text: "True" },
        { id: "false", text: "False" },
      ],
      correctOptionId: "true",
      difficulty: Difficulty.EASY,
      marks: 2,
      negativeMarks: 0.5,
    },
  });

  const q10 = await prisma.question.create({
    data: {
      categoryId: catOS.id,
      createdById: examiner.id,
      statement: "In virtual memory systems, what hardware component caches recent virtual-to-physical page translations?",
      type: QuestionType.MCQ,
      options: [
        { id: "a", text: "Arithmetic Logic Unit (ALU)" },
        { id: "b", text: "Translation Lookaside Buffer (TLB)" },
        { id: "c", text: "Direct Memory Access (DMA) Controller" },
        { id: "d", text: "Interrupt Vector Table (IVT)" },
      ],
      correctOptionId: "b",
      difficulty: Difficulty.HARD,
      marks: 2,
      negativeMarks: 0.5,
    },
  });

  const exam1 = await prisma.exam.create({
    data: {
      createdById: examiner.id,
      title: "CS-201 Midterm: Data Structures & Databases",
      description: "Comprehensive objective evaluation covering trees, graphs, ACID transactions, and indexing.",
      subject: "Computer Science",
      instructions:
        "1. Answer all 5 questions within 30 minutes.\n2. Negative marking applies (25% deduction per incorrect answer).\n3. Your answers save automatically. Do not switch tabs or exit the exam window.",
      durationMinutes: 30,
      totalMarks: 14,
      passMarks: 7,
      negativeMarkingEnabled: true,
      status: ExamStatus.PUBLISHED,
      examQuestions: {
        create: [
          { questionId: q1.id, orderIndex: 0 },
          { questionId: q2.id, orderIndex: 1 },
          { questionId: q3.id, orderIndex: 2 },
          { questionId: q4.id, orderIndex: 3 },
          { questionId: q5.id, orderIndex: 4 },
        ],
      },
    },
  });

  const exam2 = await prisma.exam.create({
    data: {
      createdById: examiner.id,
      title: "CS-301 Quiz: Operating Systems Fundamentals",
      description: "Focused assessment on deadlocks, virtual memory, CPU scheduling, and synchronization.",
      subject: "Computer Science",
      instructions:
        "1. Duration is 20 minutes.\n2. Each question carries 2 marks with -0.5 negative marking for wrong choices.\n3. You may mark questions for review before final submission.",
      durationMinutes: 20,
      totalMarks: 10,
      passMarks: 5,
      negativeMarkingEnabled: true,
      status: ExamStatus.PUBLISHED,
      examQuestions: {
        create: [
          { questionId: q6.id, orderIndex: 0 },
          { questionId: q7.id, orderIndex: 1 },
          { questionId: q8.id, orderIndex: 2 },
          { questionId: q9.id, orderIndex: 3 },
          { questionId: q10.id, orderIndex: 4 },
        ],
      },
    },
  });

  const now = new Date();
  const liveStart = new Date(now.getTime() - 15 * 60 * 1000);
  const liveEnd = new Date(now.getTime() + 4 * 60 * 60 * 1000);

  const upcomingStart = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  const upcomingEnd = new Date(now.getTime() + 26 * 60 * 60 * 1000);

  const pastStart = new Date(now.getTime() - 28 * 60 * 60 * 1000);
  const pastEnd = new Date(now.getTime() - 26 * 60 * 60 * 1000);

  const liveSchedule = await prisma.examSchedule.create({
    data: {
      examId: exam1.id,
      createdById: examiner.id,
      title: "CS-201 Fall Cohort — Live Window",
      startTime: liveStart,
      endTime: liveEnd,
      status: ScheduleStatus.ONGOING,
      eligibleCandidates: {
        create: [
          { userId: alice.id, maxAttempts: 1 },
          { userId: bob.id, maxAttempts: 1 },
          { userId: clara.id, maxAttempts: 1 },
        ],
      },
    },
  });

  await prisma.examSchedule.create({
    data: {
      examId: exam2.id,
      createdById: examiner.id,
      title: "CS-301 Upcoming Assessment",
      startTime: upcomingStart,
      endTime: upcomingEnd,
      status: ScheduleStatus.SCHEDULED,
      eligibleCandidates: {
        create: [
          { userId: alice.id, maxAttempts: 1 },
          { userId: bob.id, maxAttempts: 1 },
          { userId: clara.id, maxAttempts: 1 },
        ],
      },
    },
  });

  const pastSchedule = await prisma.examSchedule.create({
    data: {
      examId: exam2.id,
      createdById: examiner.id,
      title: "CS-301 Diagnostic Practice Run",
      startTime: pastStart,
      endTime: pastEnd,
      status: ScheduleStatus.COMPLETED,
      eligibleCandidates: {
        create: [
          { userId: alice.id, maxAttempts: 1 },
          { userId: bob.id, maxAttempts: 1 },
          { userId: clara.id, maxAttempts: 1 },
        ],
      },
    },
  });

  // Seed historical attempts & results on the past schedule for rich reports
  const bobAttempt = await prisma.examAttempt.create({
    data: {
      scheduleId: pastSchedule.id,
      userId: bob.id,
      attemptNumber: 1,
      status: AttemptStatus.EVALUATED,
      startedAt: new Date(pastStart.getTime() + 5 * 60 * 1000),
      expiresAt: new Date(pastStart.getTime() + 25 * 60 * 1000),
      submittedAt: new Date(pastStart.getTime() + 18 * 60 * 1000),
      responses: {
        create: [
          { questionId: q6.id, selectedOptionId: "c", answeredAt: new Date(pastStart.getTime() + 7 * 60 * 1000) },
          { questionId: q7.id, selectedOptionId: "true", answeredAt: new Date(pastStart.getTime() + 9 * 60 * 1000) },
          { questionId: q8.id, selectedOptionId: "b", answeredAt: new Date(pastStart.getTime() + 12 * 60 * 1000) },
          { questionId: q9.id, selectedOptionId: "false", answeredAt: new Date(pastStart.getTime() + 14 * 60 * 1000) },
          { questionId: q10.id, selectedOptionId: "b", answeredAt: new Date(pastStart.getTime() + 17 * 60 * 1000) },
        ],
      },
      result: {
        create: {
          totalMarks: 10,
          obtainedMarks: 7.5,
          percentage: 75,
          correctCount: 4,
          incorrectCount: 1,
          unansweredCount: 0,
          passed: true,
          evaluatedAt: new Date(pastStart.getTime() + 18 * 60 * 1000),
        },
      },
    },
  });

  const claraAttempt = await prisma.examAttempt.create({
    data: {
      scheduleId: pastSchedule.id,
      userId: clara.id,
      attemptNumber: 1,
      status: AttemptStatus.EVALUATED,
      isAutoSubmitted: true,
      isFlagged: true,
      startedAt: new Date(pastStart.getTime() + 10 * 60 * 1000),
      expiresAt: new Date(pastStart.getTime() + 30 * 60 * 1000),
      submittedAt: new Date(pastStart.getTime() + 30 * 60 * 1000),
      responses: {
        create: [
          { questionId: q6.id, selectedOptionId: "a", answeredAt: new Date(pastStart.getTime() + 12 * 60 * 1000) },
          { questionId: q7.id, selectedOptionId: "true", answeredAt: new Date(pastStart.getTime() + 16 * 60 * 1000) },
          { questionId: q8.id, selectedOptionId: "c", answeredAt: new Date(pastStart.getTime() + 20 * 60 * 1000) },
          { questionId: q9.id, selectedOptionId: "true", answeredAt: new Date(pastStart.getTime() + 24 * 60 * 1000) },
        ],
      },
      result: {
        create: {
          totalMarks: 10,
          obtainedMarks: 3,
          percentage: 30,
          correctCount: 2,
          incorrectCount: 2,
          unansweredCount: 1,
          passed: false,
          evaluatedAt: new Date(pastStart.getTime() + 30 * 60 * 1000),
        },
      },
    },
  });

  await prisma.activityLog.createMany({
    data: [
      {
        userId: admin.id,
        eventType: ActivityEventType.USER_CREATED,
        details: { summary: "Initialized platform user accounts" },
      },
      {
        userId: examiner.id,
        eventType: ActivityEventType.SCHEDULE_CREATED,
        details: { scheduleId: liveSchedule.id, title: liveSchedule.title },
      },
      {
        attemptId: bobAttempt.id,
        userId: bob.id,
        eventType: ActivityEventType.EXAM_SUBMITTED,
        details: { scheduleId: pastSchedule.id },
      },
      {
        attemptId: claraAttempt.id,
        userId: clara.id,
        eventType: ActivityEventType.TAB_SWITCH,
        details: { reason: "visibilitychange hidden", count: 1 },
      },
      {
        attemptId: claraAttempt.id,
        userId: clara.id,
        eventType: ActivityEventType.EXAM_AUTO_SUBMITTED,
        details: { scheduleId: pastSchedule.id },
      },
    ],
  });

  await prisma.notification.createMany({
    data: [
      {
        userId: alice.id,
        title: "Live Exam Available: CS-201 Fall Cohort",
        message: "CS-201 Midterm: Data Structures & Databases is now open. Complete it before the window closes.",
        type: NotificationType.EXAM_SCHEDULED,
        link: `/exam/${liveSchedule.id}`,
      },
      {
        userId: bob.id,
        title: "Result Published: CS-301 Diagnostic",
        message: "Your scorecard for CS-301 Diagnostic Practice Run is ready (7.5 / 10).",
        type: NotificationType.RESULT_PUBLISHED,
        link: "/candidate",
      },
      {
        userId: clara.id,
        title: "Result Published: CS-301 Diagnostic",
        message: "Your scorecard for CS-301 Diagnostic Practice Run is ready (3 / 10).",
        type: NotificationType.RESULT_PUBLISHED,
        link: "/candidate",
      },
    ],
  });

  console.log("Seed completed successfully.");
}

main()
  .catch((err) => {
    console.error("Seed error:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
