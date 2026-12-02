"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  BarChart3,
  BookMarked,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  Copy,
  Download,
  Edit2,
  FileCheck2,
  Plus,
  RefreshCw,
  Search,
  Send,
  Trash2,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { DashboardShell, type ShellUser } from "@/components/DashboardShell";
import {
  Alert,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  DashboardSkeleton,
  EmptyState,
  StatCard,
} from "@/components/ui";
import { useToast } from "@/components/ToastProvider";
import { formatDateTime } from "@/lib/utils";

interface Category {
  id: string;
  name: string;
  subject: string;
  topic: string;
  description: string | null;
}

interface QuestionItem {
  id: string;
  categoryId: string;
  statement: string;
  type: "MCQ" | "TRUE_FALSE";
  options: Array<{ id: string; text: string }>;
  correctOptionId: string;
  difficulty: "EASY" | "MEDIUM" | "HARD";
  marks: number;
  negativeMarks: number;
  isArchived: boolean;
  category: Category;
}

interface ExamItem {
  id: string;
  title: string;
  description: string | null;
  subject: string;
  instructions: string;
  durationMinutes: number;
  totalMarks: number;
  passMarks: number | null;
  passingPercentage: number | null;
  negativeMarkingEnabled: boolean;
  negativeMarkingMode: "OFF" | "PER_QUESTION" | "UNIFORM";
  uniformNegativeMarks: number;
  allowNegativeTotal: boolean;
  resultRelease: "IMMEDIATE" | "AFTER_SCHEDULE_END";
  allowAnswerReview: boolean;
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
  requireFullscreen: boolean;
  status: "DRAFT" | "PUBLISHED" | "CANCELLED";
  examQuestions: Array<{
    questionId: string;
    orderIndex: number;
    question: QuestionItem;
  }>;
  _count?: { schedules: number };
}

interface ScheduleItem {
  id: string;
  title: string;
  startTime: string;
  endTime: string;
  status: "SCHEDULED" | "ONGOING" | "COMPLETED" | "CANCELLED";
  exam: {
    id: string;
    title: string;
    subject: string;
    durationMinutes: number;
    totalMarks: number;
  };
  eligibleCandidates: Array<{
    userId: string;
    maxAttempts: number;
    user: { id: string; name: string; email: string };
  }>;
  attempts: Array<{
    id: string;
    userId: string;
    attemptNumber: number;
    status: string;
    result: { obtainedMarks: number; totalMarks: number; passed: boolean | null } | null;
  }>;
}

interface CandidateUser {
  id: string;
  name: string;
  email: string;
  isActive: boolean;
}

interface FlaggedAttemptItem {
  attemptId: string;
  flagStatus: "PENDING" | "REVIEWED" | "DISMISSED" | "ESCALATED";
  flagReviewNote: string | null;
  candidate: { id: string; name: string; email: string };
  examTitle: string;
  scheduleTitle: string;
  result: { obtainedMarks: number; totalMarks: number } | null;
  events: Array<{
    id: string;
    eventType: string;
    clientTime: string | null;
    createdAt: string;
  }>;
}

interface ReportsPayload {
  overview: {
    totalQuestions: number;
    totalExams: number;
    totalSchedules: number;
    totalEvaluatedAttempts: number;
    totalFlaggedEvents: number;
    flaggedAttemptsCount: number;
  };
  examSummaries: Array<{
    examId: string;
    title: string;
    subject: string;
    totalMarks: number;
    eligibleCount: number;
    attemptCount: number;
    avgScore: number;
    highestScore: number;
    lowestScore: number;
    passPercentage: number | null;
    questionAnalysis: Array<{
      questionId: string;
      statement: string;
      correct: number;
      incorrect: number;
      unanswered: number;
      accuracyPct: number;
    }>;
  }>;
  candidateResults: Array<{
    attemptId: string;
    attemptNumber: number;
    status: string;
    submittedAt: string | null;
    candidate: { id: string; name: string; email: string };
    examTitle: string;
    subject: string;
    scheduleTitle: string;
    result: {
      obtainedMarks: number;
      totalMarks: number;
      percentage: number;
      passed: boolean | null;
    } | null;
    flagCount: number;
  }>;
  flaggedAttempts: FlaggedAttemptItem[];
}

function toDatetimeLocalValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate()
  )}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function ExaminerDashboardClient({ user }: { user: ShellUser }) {
  const { toast } = useToast();
  const [activeTab, setActiveTab] = useState("overview");
  const [loading, setLoading] = useState(true);
  const [confirmDeleteQId, setConfirmDeleteQId] = useState<string | null>(null);
  const [confirmCancelSchId, setConfirmCancelSchId] = useState<string | null>(null);
  const [banner, setBanner] = useState<{
    type: "success" | "error" | "warning";
    text: string;
  } | null>(null);

  const [reports, setReports] = useState<ReportsPayload | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [questions, setQuestions] = useState<QuestionItem[]>([]);
  const [allQuestionsForPicker, setAllQuestionsForPicker] = useState<QuestionItem[]>([]);
  const [qPage, setQPage] = useState(1);
  const [qTotalPages, setQTotalPages] = useState(1);
  const [qTotalCount, setQTotalCount] = useState(0);
  const [exams, setExams] = useState<ExamItem[]>([]);
  const [schedules, setSchedules] = useState<ScheduleItem[]>([]);
  const [candidates, setCandidates] = useState<CandidateUser[]>([]);

  // Report filters
  const [repExamId, setRepExamId] = useState("");
  const [repSubject, setRepSubject] = useState("");
  const [repFrom, setRepFrom] = useState("");
  const [repTo, setRepTo] = useState("");

  // Flag review drafts
  const [flagDrafts, setFlagDrafts] = useState<
    Record<string, { flagStatus: FlaggedAttemptItem["flagStatus"]; flagReviewNote: string }>
  >({});

  // Question Bank filters
  const [qSearch, setQSearch] = useState("");
  const [qCategoryFilter, setQCategoryFilter] = useState("");
  const [qDifficultyFilter, setQDifficultyFilter] = useState("");
  const [qTypeFilter, setQTypeFilter] = useState("");
  const [qIncludeArchived, setQIncludeArchived] = useState(false);

  // Category Form
  const [catName, setCatName] = useState("");
  const [catSubject, setCatSubject] = useState("");
  const [catTopic, setCatTopic] = useState("");

  // Question Form
  const [editingQuestionId, setEditingQuestionId] = useState<string | null>(null);
  const [qFieldErrors, setQFieldErrors] = useState<Record<string, string>>({});
  const [qCatId, setQCatId] = useState("");
  const [qStatement, setQStatement] = useState("");
  const [qType, setQType] = useState<"MCQ" | "TRUE_FALSE">("MCQ");
  const [qOptions, setQOptions] = useState([
    { id: "a", text: "" },
    { id: "b", text: "" },
    { id: "c", text: "" },
    { id: "d", text: "" },
  ]);
  const [qCorrect, setQCorrect] = useState("a");
  const [qDiff, setQDiff] = useState<"EASY" | "MEDIUM" | "HARD">("MEDIUM");
  const [qMarks, setQMarks] = useState("2");
  const [qNegMarks, setQNegMarks] = useState("0.5");

  // Exam Form
  const [editingExamId, setEditingExamId] = useState<string | null>(null);
  const [exTitle, setExTitle] = useState("");
  const [exSubject, setExSubject] = useState("Computer Science");
  const [exDescription, setExDescription] = useState("");
  const [exInstructions, setExInstructions] = useState(
    "Answer all questions within the allotted time. Answers are saved automatically."
  );
  const [exDuration, setExDuration] = useState("30");
  const [exTotalMarks, setExTotalMarks] = useState("0");
  const [exPassMarks, setExPassMarks] = useState("");
  const [exNegMode, setExNegMode] = useState<"OFF" | "PER_QUESTION" | "UNIFORM">(
    "PER_QUESTION"
  );
  const [exUniformNeg, setExUniformNeg] = useState("0.5");
  const [exAllowNegTotal, setExAllowNegTotal] = useState(false);
  const [exResultRelease, setExResultRelease] = useState<
    "IMMEDIATE" | "AFTER_SCHEDULE_END"
  >("IMMEDIATE");
  const [exAllowReview, setExAllowReview] = useState(true);
  const [exShuffleQ, setExShuffleQ] = useState(false);
  const [exShuffleOpt, setExShuffleOpt] = useState(false);
  const [exRequireFs, setExRequireFs] = useState(false);
  const [exSelectedQIds, setExSelectedQIds] = useState<string[]>([]);

  // Schedule Form
  const [schExamId, setSchExamId] = useState("");
  const [schTitle, setSchTitle] = useState("");
  const [schStart, setSchStart] = useState(() =>
    toDatetimeLocalValue(new Date(Date.now() + 10 * 60 * 1000))
  );
  const [schEnd, setSchEnd] = useState(() =>
    toDatetimeLocalValue(new Date(Date.now() + 130 * 60 * 1000))
  );
  const [schCandidateIds, setSchCandidateIds] = useState<string[]>([]);
  const [schCsvText, setSchCsvText] = useState("");

  const buildReportQuery = useCallback(() => {
    const qs = new URLSearchParams();
    if (repExamId) qs.set("examId", repExamId);
    if (repSubject) qs.set("subject", repSubject);
    if (repFrom) qs.set("from", new Date(repFrom).toISOString());
    if (repTo) qs.set("to", new Date(repTo).toISOString());
    return qs.toString();
  }, [repExamId, repSubject, repFrom, repTo]);

  const loadQuestionsPage = useCallback(async () => {
    const qs = new URLSearchParams();
    qs.set("page", String(qPage));
    if (qSearch.trim()) qs.set("search", qSearch.trim());
    if (qCategoryFilter) qs.set("categoryId", qCategoryFilter);
    if (qDifficultyFilter) qs.set("difficulty", qDifficultyFilter);
    if (qTypeFilter) qs.set("type", qTypeFilter);
    if (qIncludeArchived) qs.set("includeArchived", "true");

    const res = await fetch(`/api/questions?${qs.toString()}`, { cache: "no-store" });
    if (res.ok) {
      const data = await res.json();
      setQuestions(data.questions ?? []);
      setQTotalPages(data.pagination?.totalPages ?? 1);
      setQTotalCount(data.pagination?.totalCount ?? 0);
    }
  }, [qPage, qSearch, qCategoryFilter, qDifficultyFilter, qTypeFilter, qIncludeArchived]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const repQuery = buildReportQuery();
      const [repRes, catRes, allQRes, exRes, schRes, candRes] = await Promise.all([
        fetch(`/api/examiner/reports${repQuery ? `?${repQuery}` : ""}`, {
          cache: "no-store",
        }),
        fetch("/api/categories", { cache: "no-store" }),
        fetch("/api/questions?all=true", { cache: "no-store" }),
        fetch("/api/exams", { cache: "no-store" }),
        fetch("/api/schedules", { cache: "no-store" }),
        fetch("/api/admin/users?role=CANDIDATE&status=active", { cache: "no-store" }),
      ]);

      if (repRes.ok) {
        const repData: ReportsPayload = await repRes.json();
        setReports(repData);
        const drafts: Record<
          string,
          { flagStatus: FlaggedAttemptItem["flagStatus"]; flagReviewNote: string }
        > = {};
        for (const fa of repData.flaggedAttempts) {
          drafts[fa.attemptId] = {
            flagStatus: fa.flagStatus,
            flagReviewNote: fa.flagReviewNote ?? "",
          };
        }
        setFlagDrafts(drafts);
      }
      if (catRes.ok) {
        const d = await catRes.json();
        setCategories(d.categories ?? []);
        if (d.categories?.length > 0) {
          setQCatId((curr) => curr || d.categories[0].id);
        }
      }
      if (allQRes.ok) {
        setAllQuestionsForPicker((await allQRes.json()).questions ?? []);
      }
      if (exRes.ok) {
        const d = await exRes.json();
        setExams(d.exams ?? []);
        const firstPub = (d.exams ?? []).find(
          (e: ExamItem) => e.status === "PUBLISHED"
        );
        if (firstPub) {
          setSchExamId((curr) => curr || firstPub.id);
        }
      }
      if (schRes.ok) setSchedules((await schRes.json()).schedules ?? []);
      if (candRes.ok) {
        setCandidates((await candRes.json()).users ?? []);
      }
      await loadQuestionsPage();
    } finally {
      setLoading(false);
    }
  }, [buildReportQuery, loadQuestionsPage]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadAll();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadAll]);

  async function handleSaveFlagReview(attemptId: string) {
    setBanner(null);
    const draft = flagDrafts[attemptId];
    if (!draft) return;
    const res = await fetch(`/api/attempts/${attemptId}/flag-review`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(draft),
    });
    const data = await res.json();
    if (!res.ok) {
      setBanner({ type: "error", text: data.error ?? "Failed to update flag review" });
      return;
    }
    setBanner({
      type: "success",
      text: `Flag review saved as ${data.attempt.flagStatus}.`,
    });
    await loadAll();
  }

  async function handleCreateCategory(e: React.FormEvent) {
    e.preventDefault();
    setBanner(null);
    const res = await fetch("/api/categories", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: catName, subject: catSubject, topic: catTopic }),
    });
    const data = await res.json();
    if (!res.ok) {
      setBanner({ type: "error", text: data.error ?? "Failed to create category" });
      return;
    }
    setCatName("");
    setCatSubject("");
    setCatTopic("");
    setBanner({ type: "success", text: `Category "${data.category.name}" added.` });
    await loadAll();
  }

  function resetQuestionForm() {
    setEditingQuestionId(null);
    setQFieldErrors({});
    setQStatement("");
    setQType("MCQ");
    setQOptions([
      { id: "a", text: "" },
      { id: "b", text: "" },
      { id: "c", text: "" },
      { id: "d", text: "" },
    ]);
    setQCorrect("a");
    setQDiff("MEDIUM");
    setQMarks("2");
    setQNegMarks("0.5");
  }

  function startEditQuestion(q: QuestionItem) {
    setEditingQuestionId(q.id);
    setQFieldErrors({});
    setQCatId(q.categoryId);
    setQStatement(q.statement);
    setQType(q.type);
    setQOptions(q.options);
    setQCorrect(q.correctOptionId);
    setQDiff(q.difficulty);
    setQMarks(String(q.marks));
    setQNegMarks(String(q.negativeMarks));
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function handleSaveQuestion(e: React.FormEvent) {
    e.preventDefault();
    setBanner(null);
    setQFieldErrors({});
    const optionsPayload =
      qType === "TRUE_FALSE"
        ? [
            { id: "true", text: "True" },
            { id: "false", text: "False" },
          ]
        : qOptions.filter((o) => o.text.trim() !== "");

    const payload = {
      categoryId: qCatId,
      statement: qStatement,
      type: qType,
      options: optionsPayload,
      correctOptionId: qCorrect,
      difficulty: qDiff,
      marks: Number(qMarks),
      negativeMarks: Number(qNegMarks),
    };

    const url = editingQuestionId
      ? `/api/questions/${editingQuestionId}`
      : "/api/questions";
    const method = editingQuestionId ? "PATCH" : "POST";

    const res = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      if (data.fieldErrors) setQFieldErrors(data.fieldErrors);
      setBanner({ type: "error", text: data.error ?? "Failed to save question" });
      return;
    }

    resetQuestionForm();
    setBanner({
      type: "success",
      text: editingQuestionId ? "Question updated." : "Question added to bank.",
    });
    await loadAll();
  }

  async function handleDeleteQuestion(id: string) {
    setBanner(null);
    const res = await fetch(`/api/questions/${id}`, { method: "DELETE" });
    const data = await res.json();
    if (!res.ok) {
      setBanner({ type: "error", text: data.error ?? "Failed to delete question" });
      return;
    }
    setBanner({
      type: "success",
      text: data.archived
        ? data.message
        : "Question removed from question bank.",
    });
    await loadAll();
  }

  function toggleExamQuestion(id: string) {
    setExSelectedQIds((prev) => {
      const next = prev.includes(id)
        ? prev.filter((item) => item !== id)
        : [...prev, id];
      const computedSum = next.reduce((sum, qId) => {
        const q = allQuestionsForPicker.find((item) => item.id === qId);
        return sum + (q?.marks ?? 0);
      }, 0);
      setExTotalMarks(String(computedSum));
      return next;
    });
  }

  function resetExamForm() {
    setEditingExamId(null);
    setExTitle("");
    setExSubject("Computer Science");
    setExDescription("");
    setExInstructions(
      "Answer all questions within the allotted time. Answers are saved automatically."
    );
    setExDuration("30");
    setExTotalMarks("0");
    setExPassMarks("");
    setExNegMode("PER_QUESTION");
    setExUniformNeg("0.5");
    setExAllowNegTotal(false);
    setExResultRelease("IMMEDIATE");
    setExAllowReview(true);
    setExShuffleQ(false);
    setExShuffleOpt(false);
    setExRequireFs(false);
    setExSelectedQIds([]);
  }

  function startEditExam(exam: ExamItem) {
    setEditingExamId(exam.id);
    setExTitle(exam.title);
    setExSubject(exam.subject);
    setExDescription(exam.description ?? "");
    setExInstructions(exam.instructions);
    setExDuration(String(exam.durationMinutes));
    setExTotalMarks(String(exam.totalMarks));
    setExPassMarks(exam.passMarks !== null ? String(exam.passMarks) : "");
    setExNegMode(exam.negativeMarkingMode);
    setExUniformNeg(String(exam.uniformNegativeMarks ?? 0));
    setExAllowNegTotal(exam.allowNegativeTotal);
    setExResultRelease(exam.resultRelease);
    setExAllowReview(exam.allowAnswerReview);
    setExShuffleQ(exam.shuffleQuestions);
    setExShuffleOpt(exam.shuffleOptions);
    setExRequireFs(exam.requireFullscreen);
    setExSelectedQIds(exam.examQuestions.map((eq) => eq.questionId));
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function handleSaveExam(status: "DRAFT" | "PUBLISHED") {
    setBanner(null);
    const payload = {
      title: exTitle,
      description: exDescription || null,
      subject: exSubject,
      instructions: exInstructions,
      durationMinutes: Number(exDuration),
      totalMarks: Number(exTotalMarks),
      passMarks: exPassMarks.trim() === "" ? null : Number(exPassMarks),
      negativeMarkingEnabled: exNegMode !== "OFF",
      negativeMarkingMode: exNegMode,
      uniformNegativeMarks: Number(exUniformNeg) || 0,
      allowNegativeTotal: exAllowNegTotal,
      resultRelease: exResultRelease,
      allowAnswerReview: exAllowReview,
      shuffleQuestions: exShuffleQ,
      shuffleOptions: exShuffleOpt,
      requireFullscreen: exRequireFs,
      status,
      questions: exSelectedQIds.map((questionId, idx) => ({
        questionId,
        orderIndex: idx,
      })),
    };

    const url = editingExamId ? `/api/exams/${editingExamId}` : "/api/exams";
    const method = editingExamId ? "PATCH" : "POST";

    const res = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      setBanner({
        type: "error",
        text: data.validationErrors?.join(" • ") || data.error || "Failed to save exam",
      });
      return;
    }

    resetExamForm();
    setBanner({
      type: "success",
      text:
        status === "PUBLISHED"
          ? "Exam validated and published successfully."
          : "Exam saved as draft.",
    });
    await loadAll();
  }

  async function handlePublishExam(id: string) {
    setBanner(null);
    const res = await fetch(`/api/exams/${id}/publish`, { method: "POST" });
    const data = await res.json();
    if (!res.ok) {
      setBanner({
        type: "error",
        text: data.validationErrors?.join(" • ") || data.error || "Validation failed",
      });
      return;
    }
    setBanner({ type: "success", text: "Exam published and ready for scheduling." });
    await loadAll();
  }

  async function handleCloneExam(id: string) {
    setBanner(null);
    const res = await fetch(`/api/exams/${id}/clone`, { method: "POST" });
    const data = await res.json();
    if (!res.ok) {
      setBanner({ type: "error", text: data.error ?? "Failed to clone exam" });
      return;
    }
    setBanner({ type: "success", text: `Cloned into draft "${data.exam.title}".` });
    await loadAll();
  }

  async function handleCreateSchedule(e: React.FormEvent) {
    e.preventDefault();
    setBanner(null);
    const res = await fetch("/api/schedules", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        examId: schExamId,
        title: schTitle,
        startTime: new Date(schStart).toISOString(),
        endTime: new Date(schEnd).toISOString(),
        candidateIds: schCandidateIds,
        candidateEmailsCsv: schCsvText || undefined,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setBanner({ type: "error", text: data.error ?? "Failed to schedule exam" });
      return;
    }
    setSchTitle("");
    setSchCandidateIds([]);
    setSchCsvText("");
    if (data.unknownEmails?.length > 0) {
      setBanner({
        type: "warning",
        text: `Scheduled exam, but skipped unknown candidate emails: ${data.unknownEmails.join(", ")}`,
      });
    } else {
      setBanner({
        type: "success",
        text: "Exam scheduled and eligible candidates notified.",
      });
    }
    await loadAll();
  }

  async function handleExtendSchedule(schedule: ScheduleItem, extraMinutes: number) {
    setBanner(null);
    const newEnd = new Date(
      new Date(schedule.endTime).getTime() + extraMinutes * 60 * 1000
    );
    const res = await fetch(`/api/schedules/${schedule.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ endTime: newEnd.toISOString() }),
    });
    const data = await res.json();
    if (!res.ok) {
      setBanner({ type: "error", text: data.error ?? "Failed to extend schedule" });
      return;
    }
    setBanner({
      type: "success",
      text: `Extended "${schedule.title}" end time by ${extraMinutes} minutes.`,
    });
    await loadAll();
  }

  async function handleGrantReattempt(scheduleId: string, userId: string) {
    setBanner(null);
    const res = await fetch(`/api/schedules/${scheduleId}/reattempt`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId }),
    });
    const data = await res.json();
    if (!res.ok) {
      setBanner({ type: "error", text: data.error ?? "Failed to grant re-attempt" });
      return;
    }
    setBanner({
      type: "success",
      text: `Re-attempt granted (max attempts now ${data.eligibility.maxAttempts}).`,
    });
    await loadAll();
  }

  async function handleUpdateScheduleStatus(
    scheduleId: string,
    status: "SCHEDULED" | "ONGOING" | "COMPLETED" | "CANCELLED"
  ) {
    setBanner(null);
    const res = await fetch(`/api/schedules/${scheduleId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });
    const data = await res.json();
    if (!res.ok) {
      setBanner({ type: "error", text: data.error ?? "Failed to update schedule" });
      return;
    }
    setBanner({ type: "success", text: `Schedule status updated to ${status}.` });
    await loadAll();
  }

  const publishedExams = exams.filter((e) => e.status === "PUBLISHED");
  const csvExportUrl = `/api/examiner/reports?${buildReportQuery()}${
    buildReportQuery() ? "&" : ""
  }format=csv`;

  const navItems = [
    { id: "overview", label: "Reports & Integrity", icon: <BarChart3 className="h-4 w-4" /> },
    { id: "questions", label: "Question Bank", icon: <BookMarked className="h-4 w-4" /> },
    { id: "exams", label: "Exams", icon: <ClipboardList className="h-4 w-4" /> },
    { id: "schedules", label: "Scheduling", icon: <CalendarClock className="h-4 w-4" /> },
  ];

  return (
    <DashboardShell
      user={user}
      navItems={navItems}
      activeTab={activeTab}
      onTabChange={setActiveTab}
      subtitle="Examiner Workbench"
    >
      {banner && (
        <Alert
          variant={
            banner.type === "error"
              ? "error"
              : banner.type === "warning"
                ? "warning"
                : "success"
          }
        >
          {banner.text}
        </Alert>
      )}

      {loading ? (
        <DashboardSkeleton />
      ) : (
        <>
          {activeTab === "overview" && reports && (
            <div className="space-y-6">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
                <StatCard label="Question Bank" value={reports.overview.totalQuestions} />
                <StatCard label="My Exams" value={reports.overview.totalExams} />
                <StatCard
                  label="Schedules"
                  value={reports.overview.totalSchedules}
                  tone="primary"
                />
                <StatCard
                  label="Evaluated Attempts"
                  value={reports.overview.totalEvaluatedAttempts}
                  tone="success"
                />
                <StatCard
                  label="Flagged Attempts"
                  value={reports.overview.flaggedAttemptsCount}
                  tone="warning"
                />
              </div>

              {/* Report filters + CSV Export (FR-DB-06) */}
              <Card className="p-4">
                <div className="flex flex-wrap items-end gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-600">
                      Filter Exam
                    </label>
                    <select
                      value={repExamId}
                      onChange={(e) => setRepExamId(e.target.value)}
                      className="mt-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                    >
                      <option value="">All Exams</option>
                      {exams.map((e) => (
                        <option key={e.id} value={e.id}>
                          {e.title}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600">
                      Subject
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. Computer Science"
                      value={repSubject}
                      onChange={(e) => setRepSubject(e.target.value)}
                      className="mt-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600">
                      From
                    </label>
                    <input
                      type="date"
                      value={repFrom}
                      onChange={(e) => setRepFrom(e.target.value)}
                      className="mt-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600">
                      To
                    </label>
                    <input
                      type="date"
                      value={repTo}
                      onChange={(e) => setRepTo(e.target.value)}
                      className="mt-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                    />
                  </div>
                  <a href={csvExportUrl}>
                    <Button variant="outline" size="sm" type="button">
                      <Download className="h-4 w-4" />
                      Export CSV
                    </Button>
                  </a>
                </div>
              </Card>

              <div className="grid gap-6 lg:grid-cols-2">
                <Card className="p-6">
                  <h2 className="text-base font-semibold text-slate-900">
                    Exam Score Summary (Avg vs Highest)
                  </h2>
                  {reports.examSummaries.every((e) => e.attemptCount === 0) ? (
                    <div className="mt-4">
                      <EmptyState
                        title="No evaluated attempts yet"
                        description="Chart metrics will appear once candidates complete an exam."
                      />
                    </div>
                  ) : (
                    <div className="mt-4 h-64">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart
                          data={reports.examSummaries.map((e) => ({
                            name:
                              e.title.length > 18
                                ? `${e.title.slice(0, 18)}…`
                                : e.title,
                            avg: e.avgScore,
                            highest: e.highestScore,
                          }))}
                        >
                          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                          <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                          <YAxis tick={{ fontSize: 11 }} />
                          <Tooltip />
                          <Bar
                            dataKey="avg"
                            name="Average"
                            fill="#4f46e5"
                            radius={[4, 4, 0, 0]}
                          />
                          <Bar
                            dataKey="highest"
                            name="Highest"
                            fill="#10b981"
                            radius={[4, 4, 0, 0]}
                          />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                </Card>

                <Card className="p-6">
                  <h2 className="text-base font-semibold text-slate-900">
                    Exam-Wise Statistics
                  </h2>
                  {reports.examSummaries.length === 0 ? (
                    <div className="mt-4">
                      <EmptyState
                        title="No exams match filters"
                        description="Adjust filters or create an exam."
                      />
                    </div>
                  ) : (
                    <div className="mt-4 overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-slate-200 uppercase text-slate-500">
                          <tr>
                            <th className="py-2 pr-3">Exam</th>
                            <th className="py-2 pr-3">Started/Elig</th>
                            <th className="py-2 pr-3">Avg</th>
                            <th className="py-2 pr-3">High / Low</th>
                            <th className="py-2">Pass %</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {reports.examSummaries.map((ex) => (
                            <tr key={ex.examId}>
                              <td className="py-2.5 pr-3 font-medium text-slate-900">
                                {ex.title}
                              </td>
                              <td className="py-2.5 pr-3">
                                {ex.attemptCount} / {ex.eligibleCount}
                              </td>
                              <td className="py-2.5 pr-3">
                                {ex.attemptCount > 0
                                  ? `${ex.avgScore} / ${ex.totalMarks}`
                                  : "—"}
                              </td>
                              <td className="py-2.5 pr-3">
                                {ex.attemptCount > 0
                                  ? `${ex.highestScore} / ${ex.lowestScore}`
                                  : "—"}
                              </td>
                              <td className="py-2.5">
                                {ex.passPercentage !== null
                                  ? `${ex.passPercentage}%`
                                  : "—"}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </Card>
              </div>

              <Card className="p-6">
                <h2 className="text-base font-semibold text-slate-900">
                  Question-Wise Correct / Incorrect Analysis
                </h2>
                {reports.examSummaries.filter((ex) => ex.attemptCount > 0).length ===
                0 ? (
                  <p className="mt-3 text-sm text-slate-500">
                    No question-level statistics available until candidates submit
                    attempts.
                  </p>
                ) : (
                  <div className="mt-4 space-y-4">
                    {reports.examSummaries
                      .filter((ex) => ex.attemptCount > 0)
                      .map((ex) => (
                        <div key={ex.examId} className="space-y-2">
                          <h3 className="text-sm font-semibold text-indigo-700">
                            {ex.title}
                          </h3>
                          <div className="overflow-x-auto">
                            <table className="w-full text-left text-xs">
                              <thead className="border-b border-slate-200 text-slate-500 uppercase">
                                <tr>
                                  <th className="py-2 pr-3">Question</th>
                                  <th className="py-2 pr-3">Correct</th>
                                  <th className="py-2 pr-3">Incorrect</th>
                                  <th className="py-2 pr-3">Unanswered</th>
                                  <th className="py-2">Accuracy</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100">
                                {ex.questionAnalysis.map((qa) => (
                                  <tr key={qa.questionId}>
                                    <td className="py-2 pr-3 max-w-md truncate text-slate-800">
                                      {qa.statement}
                                    </td>
                                    <td className="py-2 pr-3 text-emerald-700 font-medium">
                                      {qa.correct}
                                    </td>
                                    <td className="py-2 pr-3 text-rose-700 font-medium">
                                      {qa.incorrect}
                                    </td>
                                    <td className="py-2 pr-3 text-slate-500">
                                      {qa.unanswered}
                                    </td>
                                    <td className="py-2 font-semibold">
                                      {qa.accuracyPct}%
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      ))}
                  </div>
                )}
              </Card>

              <div className="grid gap-6 lg:grid-cols-2">
                <Card className="p-6">
                  <h2 className="text-base font-semibold text-slate-900">
                    Candidate Results
                  </h2>
                  {reports.candidateResults.length === 0 ? (
                    <div className="mt-4">
                      <EmptyState
                        title="No submissions recorded"
                        description="Candidate results will populate here as attempts are evaluated."
                      />
                    </div>
                  ) : (
                    <div className="mt-3 overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-slate-200 uppercase text-slate-500">
                          <tr>
                            <th className="py-2 pr-3">Candidate</th>
                            <th className="py-2 pr-3">Exam</th>
                            <th className="py-2 pr-3">Score</th>
                            <th className="py-2 pr-3">Flags</th>
                            <th className="py-2 text-right">Scorecard</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {reports.candidateResults.map((cr) => (
                            <tr key={cr.attemptId}>
                              <td className="py-2.5 pr-3">
                                <p className="font-medium text-slate-900">
                                  {cr.candidate.name}
                                </p>
                                <p className="text-slate-500">{cr.candidate.email}</p>
                              </td>
                              <td className="py-2.5 pr-3 text-slate-700">
                                {cr.examTitle}
                              </td>
                              <td className="py-2.5 pr-3 font-semibold">
                                {cr.result
                                  ? `${cr.result.obtainedMarks}/${cr.result.totalMarks}`
                                  : "—"}
                              </td>
                              <td className="py-2.5 pr-3">
                                {cr.flagCount > 0 ? (
                                  <Badge variant="warning">{cr.flagCount}</Badge>
                                ) : (
                                  <span className="text-slate-400">0</span>
                                )}
                              </td>
                              <td className="py-2.5 text-right">
                                <Link
                                  href={`/results/${cr.attemptId}`}
                                  className="inline-flex items-center gap-1 font-medium text-indigo-600 hover:underline"
                                >
                                  <FileCheck2 className="h-3.5 w-3.5" /> View
                                </Link>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </Card>

                {/* Flagged Attempts Review Workflow (FR-MP-04..06) */}
                <Card className="p-6">
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="h-5 w-5 text-amber-600" />
                    <h2 className="text-base font-semibold text-slate-900">
                      Flagged Attempts Review Queue
                    </h2>
                  </div>
                  <p className="mt-1 text-xs text-slate-500">
                    Flags are indicators requiring human review — never proof of
                    misconduct and never alter scores automatically.
                  </p>
                  {reports.flaggedAttempts.length === 0 ? (
                    <div className="mt-4">
                      <EmptyState
                        title="No flagged attempts"
                        description="Attempts with focus switches, copy-paste, or fullscreen exits appear here."
                      />
                    </div>
                  ) : (
                    <div className="mt-3 max-h-96 overflow-y-auto space-y-3 text-xs">
                      {reports.flaggedAttempts.map((fa) => {
                        const draft = flagDrafts[fa.attemptId] ?? {
                          flagStatus: fa.flagStatus,
                          flagReviewNote: fa.flagReviewNote ?? "",
                        };
                        return (
                          <div
                            key={fa.attemptId}
                            className="rounded-lg border border-slate-200 p-3 space-y-2"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div>
                                <p className="font-semibold text-slate-900">
                                  {fa.candidate.name} · {fa.examTitle}
                                </p>
                                <p className="text-slate-500">
                                  {fa.events.length} event(s) ·{" "}
                                  {fa.result
                                    ? `Score: ${fa.result.obtainedMarks}/${fa.result.totalMarks}`
                                    : "In progress"}
                                </p>
                              </div>
                              <Badge
                                variant={
                                  fa.flagStatus === "ESCALATED"
                                    ? "danger"
                                    : fa.flagStatus === "DISMISSED"
                                      ? "default"
                                      : fa.flagStatus === "REVIEWED"
                                        ? "success"
                                        : "warning"
                                }
                              >
                                {fa.flagStatus}
                              </Badge>
                            </div>

                            <div className="flex flex-wrap gap-1.5">
                              {fa.events.slice(0, 6).map((ev) => (
                                <span
                                  key={ev.id}
                                  className="rounded bg-amber-50 border border-amber-200 px-1.5 py-0.5 text-[11px] text-amber-800"
                                >
                                  {ev.eventType} ({formatDateTime(ev.createdAt)})
                                </span>
                              ))}
                            </div>

                            <div className="flex flex-wrap gap-2 pt-1">
                              <select
                                value={draft.flagStatus}
                                onChange={(e) =>
                                  setFlagDrafts((prev) => ({
                                    ...prev,
                                    [fa.attemptId]: {
                                      ...draft,
                                      flagStatus: e.target
                                        .value as FlaggedAttemptItem["flagStatus"],
                                    },
                                  }))
                                }
                                className="rounded border border-slate-300 px-2 py-1 text-xs"
                              >
                                <option value="PENDING">PENDING</option>
                                <option value="REVIEWED">REVIEWED</option>
                                <option value="DISMISSED">DISMISSED</option>
                                <option value="ESCALATED">ESCALATED</option>
                              </select>
                              <input
                                type="text"
                                placeholder="Reviewer note..."
                                value={draft.flagReviewNote}
                                onChange={(e) =>
                                  setFlagDrafts((prev) => ({
                                    ...prev,
                                    [fa.attemptId]: {
                                      ...draft,
                                      flagReviewNote: e.target.value,
                                    },
                                  }))
                                }
                                className="flex-1 min-w-[140px] rounded border border-slate-300 px-2 py-1 text-xs"
                              />
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => handleSaveFlagReview(fa.attemptId)}
                              >
                                Save Review
                              </Button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </Card>
              </div>
            </div>
          )}

          {activeTab === "questions" && (
            <div className="space-y-6">
              <div className="grid gap-6 lg:grid-cols-3">
                <Card className="p-5 lg:col-span-1 space-y-4 self-start">
                  <h2 className="text-base font-semibold text-slate-900">
                    Add Question Category
                  </h2>
                  <form onSubmit={handleCreateCategory} className="space-y-3">
                    <input
                      type="text"
                      required
                      placeholder="Category Name (e.g., Linear Algebra)"
                      value={catName}
                      onChange={(e) => setCatName(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                    <input
                      type="text"
                      required
                      placeholder="Subject (e.g., Mathematics)"
                      value={catSubject}
                      onChange={(e) => setCatSubject(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                    <input
                      type="text"
                      required
                      placeholder="Topic (e.g., Eigenvalues)"
                      value={catTopic}
                      onChange={(e) => setCatTopic(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                    <Button type="submit" size="sm" className="w-full">
                      <Plus className="h-4 w-4" /> Create Category
                    </Button>
                  </form>
                </Card>

                <Card className="p-5 lg:col-span-2 space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="text-base font-semibold text-slate-900">
                      {editingQuestionId ? "Edit Question" : "Create New Question"}
                    </h2>
                    {editingQuestionId && (
                      <Button variant="ghost" size="sm" onClick={resetQuestionForm}>
                        Cancel Edit
                      </Button>
                    )}
                  </div>
                  <form onSubmit={handleSaveQuestion} className="space-y-4">
                    <div className="grid gap-3 sm:grid-cols-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-600">
                          Category
                        </label>
                        <select
                          required
                          value={qCatId}
                          onChange={(e) => setQCatId(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                        >
                          <option value="">Select category</option>
                          {categories.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.subject} — {c.topic}
                            </option>
                          ))}
                        </select>
                        {qFieldErrors.categoryId && (
                          <p className="mt-1 text-xs text-rose-600">
                            {qFieldErrors.categoryId}
                          </p>
                        )}
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600">
                          Type
                        </label>
                        <select
                          value={qType}
                          onChange={(e) => {
                            const nextType = e.target.value as "MCQ" | "TRUE_FALSE";
                            setQType(nextType);
                            setQCorrect(nextType === "TRUE_FALSE" ? "true" : "a");
                          }}
                          className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                        >
                          <option value="MCQ">Multiple Choice (MCQ)</option>
                          <option value="TRUE_FALSE">True / False</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600">
                          Difficulty
                        </label>
                        <select
                          value={qDiff}
                          onChange={(e) =>
                            setQDiff(e.target.value as "EASY" | "MEDIUM" | "HARD")
                          }
                          className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                        >
                          <option value="EASY">Easy</option>
                          <option value="MEDIUM">Medium</option>
                          <option value="HARD">Hard</option>
                        </select>
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-600">
                        Question Statement
                      </label>
                      <textarea
                        required
                        rows={2}
                        value={qStatement}
                        onChange={(e) => setQStatement(e.target.value)}
                        placeholder="Enter question text..."
                        className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                      />
                      {qFieldErrors.statement && (
                        <p className="mt-1 text-xs text-rose-600">
                          {qFieldErrors.statement}
                        </p>
                      )}
                    </div>

                    {qType === "MCQ" ? (
                      <div className="space-y-2">
                        <label className="block text-xs font-medium text-slate-600">
                          Options (2–6 options, select radio for correct answer)
                        </label>
                        <div className="grid gap-2 sm:grid-cols-2">
                          {qOptions.map((opt, idx) => (
                            <div key={opt.id} className="flex items-center gap-2">
                              <input
                                type="radio"
                                name="correctMcq"
                                checked={qCorrect === opt.id}
                                onChange={() => setQCorrect(opt.id)}
                                aria-label={`Mark option ${opt.id} correct`}
                              />
                              <input
                                type="text"
                                required={idx < 2}
                                placeholder={`Option ${opt.id.toUpperCase()}`}
                                value={opt.text}
                                onChange={(e) => {
                                  const next = [...qOptions];
                                  next[idx] = { ...opt, text: e.target.value };
                                  setQOptions(next);
                                }}
                                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                              />
                            </div>
                          ))}
                        </div>
                        {qFieldErrors.options && (
                          <p className="text-xs text-rose-600">{qFieldErrors.options}</p>
                        )}
                      </div>
                    ) : (
                      <div className="flex items-center gap-6 text-sm">
                        <span className="text-xs font-medium text-slate-600">
                          Correct Answer:
                        </span>
                        <label className="inline-flex items-center gap-2">
                          <input
                            type="radio"
                            name="tfCorrect"
                            checked={qCorrect === "true"}
                            onChange={() => setQCorrect("true")}
                          />
                          True
                        </label>
                        <label className="inline-flex items-center gap-2">
                          <input
                            type="radio"
                            name="tfCorrect"
                            checked={qCorrect === "false"}
                            onChange={() => setQCorrect("false")}
                          />
                          False
                        </label>
                      </div>
                    )}

                    <div className="grid gap-3 sm:grid-cols-3 items-end">
                      <div>
                        <label className="block text-xs font-medium text-slate-600">
                          Marks (0.01–100)
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          min="0.01"
                          max="100"
                          required
                          value={qMarks}
                          onChange={(e) => setQMarks(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                        />
                        {qFieldErrors.marks && (
                          <p className="mt-1 text-xs text-rose-600">
                            {qFieldErrors.marks}
                          </p>
                        )}
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600">
                          Negative Marks (0 to Marks)
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          required
                          value={qNegMarks}
                          onChange={(e) => setQNegMarks(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                        />
                        {qFieldErrors.negativeMarks && (
                          <p className="mt-1 text-xs text-rose-600">
                            {qFieldErrors.negativeMarks}
                          </p>
                        )}
                      </div>
                      <Button type="submit">
                        <Plus className="h-4 w-4" />
                        {editingQuestionId ? "Save Question" : "Add Question"}
                      </Button>
                    </div>
                  </form>

                  {/* Live Candidate Preview (Design Doc Section 6.3, 8.2) */}
                  <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-4 space-y-3">
                    <div className="flex items-center justify-between text-xs text-[#475569]">
                      <span className="font-semibold text-[#0F172A]">
                        Live Candidate Preview
                      </span>
                      <span>
                        +{qMarks || "0"} / -{qNegMarks || "0"} marks
                      </span>
                    </div>
                    <p className="text-[16px] leading-[24px] text-[#0F172A]">
                      {qStatement.trim() || "Your question statement will appear here..."}
                    </p>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {(qType === "TRUE_FALSE"
                        ? [
                            { id: "true", text: "True" },
                            { id: "false", text: "False" },
                          ]
                        : qOptions.filter((o) => o.text.trim() !== "")
                      ).map((opt, idx) => (
                        <div
                          key={opt.id}
                          className={`rounded-lg border px-3 py-2 text-sm flex items-center gap-2 ${
                            opt.id === qCorrect
                              ? "border-[#2563EB] bg-[#EFF6FF] font-medium text-[#0F172A]"
                              : "border-[#E2E8F0] bg-white text-[#475569]"
                          }`}
                        >
                          <span className="text-xs font-semibold">
                            {String.fromCharCode(65 + idx)}.
                          </span>
                          <span>{opt.text}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </Card>
              </div>

              <Card className="p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="text-base font-semibold text-slate-900">
                    Question Bank ({qTotalCount})
                  </h2>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative">
                      <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
                      <input
                        type="text"
                        placeholder="Search statement or topic..."
                        value={qSearch}
                        onChange={(e) => {
                          setQPage(1);
                          setQSearch(e.target.value);
                        }}
                        className="rounded-lg border border-slate-300 pl-8 pr-3 py-1.5 text-sm"
                      />
                    </div>
                    <select
                      value={qCategoryFilter}
                      onChange={(e) => {
                        setQPage(1);
                        setQCategoryFilter(e.target.value);
                      }}
                      className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                    >
                      <option value="">All Categories</option>
                      {categories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.subject} — {c.topic}
                        </option>
                      ))}
                    </select>
                    <select
                      value={qDifficultyFilter}
                      onChange={(e) => {
                        setQPage(1);
                        setQDifficultyFilter(e.target.value);
                      }}
                      className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                    >
                      <option value="">All Difficulties</option>
                      <option value="EASY">Easy</option>
                      <option value="MEDIUM">Medium</option>
                      <option value="HARD">Hard</option>
                    </select>
                    <select
                      value={qTypeFilter}
                      onChange={(e) => {
                        setQPage(1);
                        setQTypeFilter(e.target.value);
                      }}
                      className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                    >
                      <option value="">All Types</option>
                      <option value="MCQ">MCQ</option>
                      <option value="TRUE_FALSE">True/False</option>
                    </select>
                    <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">
                      <input
                        type="checkbox"
                        checked={qIncludeArchived}
                        onChange={(e) => {
                          setQPage(1);
                          setQIncludeArchived(e.target.checked);
                        }}
                      />
                      Archived
                    </label>
                  </div>
                </div>

                {questions.length === 0 ? (
                  <EmptyState
                    title="No matching questions"
                    description="Adjust your filters or add a new question above."
                  />
                ) : (
                  <>
                    <div className="divide-y divide-slate-100">
                      {questions.map((q) => (
                        <div
                          key={q.id}
                          className="py-3.5 flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between"
                        >
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <Badge variant="info">{q.category.topic}</Badge>
                              <Badge variant="default">{q.type}</Badge>
                              <Badge
                                variant={
                                  q.difficulty === "HARD"
                                    ? "danger"
                                    : q.difficulty === "MEDIUM"
                                      ? "warning"
                                      : "success"
                                }
                              >
                                {q.difficulty}
                              </Badge>
                              {q.isArchived && <Badge variant="warning">Archived</Badge>}
                              <span className="text-xs text-slate-500">
                                +{q.marks} / -{q.negativeMarks} marks
                              </span>
                            </div>
                            <p className="text-sm font-medium text-slate-900">
                              {q.statement}
                            </p>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => startEditQuestion(q)}
                            >
                              <Edit2 className="h-3.5 w-3.5" />
                              Edit
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              aria-label="Delete or archive question"
                              onClick={() => setConfirmDeleteQId(q.id)}
                            >
                              <Trash2 className="h-3.5 w-3.5 text-[#B91C1C]" />
                            </Button>
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="flex items-center justify-between border-t border-slate-100 pt-3 text-xs text-slate-600">
                      <span>
                        Page {qPage} of {qTotalPages} (20 items/page)
                      </span>
                      <div className="flex gap-2">
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={qPage <= 1}
                          onClick={() => setQPage((p) => Math.max(1, p - 1))}
                        >
                          Previous
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={qPage >= qTotalPages}
                          onClick={() => setQPage((p) => Math.min(qTotalPages, p + 1))}
                        >
                          Next
                        </Button>
                      </div>
                    </div>
                  </>
                )}
              </Card>
            </div>
          )}

          {activeTab === "exams" && (
            <div className="space-y-6">
              <Card className="p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-semibold text-slate-900">
                    {editingExamId ? "Edit Exam" : "Build New Exam"}
                  </h2>
                  {editingExamId && (
                    <Button variant="ghost" size="sm" onClick={resetExamForm}>
                      Cancel Edit
                    </Button>
                  )}
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-medium text-slate-600">
                      Exam Title
                    </label>
                    <input
                      type="text"
                      value={exTitle}
                      onChange={(e) => setExTitle(e.target.value)}
                      placeholder="CS-202 Final Assessment"
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600">
                      Subject
                    </label>
                    <input
                      type="text"
                      value={exSubject}
                      onChange={(e) => setExSubject(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-600">
                      Duration (mins)
                    </label>
                    <input
                      type="number"
                      min="1"
                      max="600"
                      value={exDuration}
                      onChange={(e) => setExDuration(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600">
                      Total Marks (auto-summed)
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      value={exTotalMarks}
                      onChange={(e) => setExTotalMarks(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600">
                      Pass Marks (optional)
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      value={exPassMarks}
                      onChange={(e) => setExPassMarks(e.target.value)}
                      placeholder="e.g. 5"
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600">
                      Negative Marking
                    </label>
                    <select
                      value={exNegMode}
                      onChange={(e) =>
                        setExNegMode(
                          e.target.value as "OFF" | "PER_QUESTION" | "UNIFORM"
                        )
                      }
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    >
                      <option value="PER_QUESTION">Per Question</option>
                      <option value="UNIFORM">Uniform Value</option>
                      <option value="OFF">Disabled</option>
                    </select>
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-3">
                  {exNegMode === "UNIFORM" && (
                    <div>
                      <label className="block text-xs font-medium text-slate-600">
                        Uniform Negative Deduction
                      </label>
                      <input
                        type="number"
                        step="0.25"
                        min="0"
                        value={exUniformNeg}
                        onChange={(e) => setExUniformNeg(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                      />
                    </div>
                  )}
                  <div>
                    <label className="block text-xs font-medium text-slate-600">
                      Result Release Policy
                    </label>
                    <select
                      value={exResultRelease}
                      onChange={(e) =>
                        setExResultRelease(
                          e.target.value as "IMMEDIATE" | "AFTER_SCHEDULE_END"
                        )
                      }
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    >
                      <option value="IMMEDIATE">Immediate after submit</option>
                      <option value="AFTER_SCHEDULE_END">After schedule end time</option>
                    </select>
                  </div>
                  <div className="flex flex-wrap items-center gap-4 pt-4 text-xs text-slate-700 sm:col-span-2">
                    <label className="inline-flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={exShuffleQ}
                        onChange={(e) => setExShuffleQ(e.target.checked)}
                      />
                      Shuffle questions
                    </label>
                    <label className="inline-flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={exShuffleOpt}
                        onChange={(e) => setExShuffleOpt(e.target.checked)}
                      />
                      Shuffle options
                    </label>
                    <label className="inline-flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={exAllowReview}
                        onChange={(e) => setExAllowReview(e.target.checked)}
                      />
                      Allow answer review
                    </label>
                    <label className="inline-flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={exAllowNegTotal}
                        onChange={(e) => setExAllowNegTotal(e.target.checked)}
                      />
                      Allow negative total score
                    </label>
                    <label className="inline-flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={exRequireFs}
                        onChange={(e) => setExRequireFs(e.target.checked)}
                      />
                      Prefer fullscreen
                    </label>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600">
                    Candidate Instructions
                  </label>
                  <textarea
                    rows={2}
                    value={exInstructions}
                    onChange={(e) => setExInstructions(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-2">
                    Select Questions ({exSelectedQIds.length} selected)
                  </label>
                  <div className="max-h-64 overflow-y-auto rounded-lg border border-slate-200 divide-y divide-slate-100">
                    {allQuestionsForPicker.map((q) => {
                      const checked = exSelectedQIds.includes(q.id);
                      return (
                        <label
                          key={q.id}
                          className="flex items-start gap-3 px-3 py-2.5 text-sm hover:bg-slate-50 cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleExamQuestion(q.id)}
                            className="mt-1"
                          />
                          <div className="flex-1">
                            <p className="text-slate-900">{q.statement}</p>
                            <p className="text-xs text-slate-500">
                              {q.category.topic} · {q.type} · +{q.marks} / -
                              {q.negativeMarks}
                            </p>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </div>

                <div className="flex flex-wrap gap-3">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => handleSaveExam("DRAFT")}
                  >
                    Save as Draft
                  </Button>
                  <Button type="button" onClick={() => handleSaveExam("PUBLISHED")}>
                    <Send className="h-4 w-4" />
                    Validate &amp; Publish Exam
                  </Button>
                </div>
              </Card>

              <Card className="p-6 space-y-4">
                <h2 className="text-base font-semibold text-slate-900">
                  My Exams ({exams.length})
                </h2>
                <div className="divide-y divide-slate-100">
                  {exams.map((exam) => (
                    <div
                      key={exam.id}
                      className="py-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge
                            variant={exam.status === "PUBLISHED" ? "success" : "warning"}
                          >
                            {exam.status}
                          </Badge>
                          <span className="text-xs text-slate-500">{exam.subject}</span>
                          {exam.shuffleQuestions && (
                            <Badge variant="info">Shuffled</Badge>
                          )}
                        </div>
                        <h3 className="mt-1 font-semibold text-slate-900">
                          {exam.title}
                        </h3>
                        <p className="text-xs text-slate-600">
                          {exam.examQuestions.length} questions · {exam.durationMinutes}{" "}
                          mins · {exam.totalMarks} marks ·{" "}
                          {exam._count?.schedules ?? 0} schedule(s)
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {exam.status === "DRAFT" && (
                          <Button
                            size="sm"
                            onClick={() => handlePublishExam(exam.id)}
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Publish
                          </Button>
                        )}
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => startEditExam(exam)}
                        >
                          <Edit2 className="h-3.5 w-3.5" />
                          Edit
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleCloneExam(exam.id)}
                        >
                          <Copy className="h-3.5 w-3.5" />
                          Clone
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              </Card>
            </div>
          )}

          {activeTab === "schedules" && (
            <div className="space-y-6">
              <Card className="p-6 space-y-4">
                <h2 className="text-base font-semibold text-slate-900">
                  Schedule Published Exam
                </h2>
                {publishedExams.length === 0 ? (
                  <Alert variant="warning">
                    Publish at least one exam in the Exams tab before creating a
                    schedule.
                  </Alert>
                ) : (
                  <form onSubmit={handleCreateSchedule} className="space-y-4">
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div>
                        <label className="block text-xs font-medium text-slate-600">
                          Published Exam
                        </label>
                        <select
                          required
                          value={schExamId}
                          onChange={(e) => setSchExamId(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                        >
                          <option value="">Select exam</option>
                          {publishedExams.map((e) => (
                            <option key={e.id} value={e.id}>
                              {e.title} ({e.durationMinutes} mins)
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600">
                          Schedule Title
                        </label>
                        <input
                          type="text"
                          required
                          placeholder="Section A — Evening Slot"
                          value={schTitle}
                          onChange={(e) => setSchTitle(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                        />
                      </div>
                    </div>

                    <div className="grid gap-4 sm:grid-cols-2">
                      <div>
                        <label className="block text-xs font-medium text-slate-600">
                          Start Date &amp; Time (must be in future)
                        </label>
                        <input
                          type="datetime-local"
                          required
                          value={schStart}
                          onChange={(e) => setSchStart(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600">
                          End Date &amp; Time (&gt; start + duration)
                        </label>
                        <input
                          type="datetime-local"
                          required
                          value={schEnd}
                          onChange={(e) => setSchEnd(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                        />
                      </div>
                    </div>

                    <div className="grid gap-4 lg:grid-cols-2">
                      <div>
                        <div className="flex items-center justify-between mb-2">
                          <label className="text-xs font-medium text-slate-600">
                            Assign Candidates ({schCandidateIds.length} selected)
                          </label>
                          <button
                            type="button"
                            onClick={() =>
                              setSchCandidateIds(
                                schCandidateIds.length === candidates.length
                                  ? []
                                  : candidates.map((c) => c.id)
                              )
                            }
                            className="text-xs font-medium text-indigo-600 hover:underline"
                          >
                            {schCandidateIds.length === candidates.length
                              ? "Clear All"
                              : "Select All"}
                          </button>
                        </div>
                        <div className="grid gap-2 rounded-lg border border-slate-200 p-3 max-h-40 overflow-y-auto">
                          {candidates.map((c) => (
                            <label
                              key={c.id}
                              className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer"
                            >
                              <input
                                type="checkbox"
                                checked={schCandidateIds.includes(c.id)}
                                onChange={() =>
                                  setSchCandidateIds((prev) =>
                                    prev.includes(c.id)
                                      ? prev.filter((id) => id !== c.id)
                                      : [...prev, c.id]
                                  )
                                }
                              />
                              <span className="truncate">
                                {c.name} ({c.email})
                              </span>
                            </label>
                          ))}
                        </div>
                      </div>

                      <div>
                        <div className="flex items-center justify-between mb-2">
                          <label className="text-xs font-medium text-slate-600">
                            Or Paste / Upload CSV of Candidate Emails
                          </label>
                          <input
                            type="file"
                            accept=".csv,text/csv"
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              if (!file) return;
                              file.text().then((txt) => setSchCsvText(txt));
                            }}
                            className="text-xs text-slate-600"
                          />
                        </div>
                        <textarea
                          rows={5}
                          placeholder={"email\nalice@oes.edu\nbob@oes.edu"}
                          value={schCsvText}
                          onChange={(e) => setSchCsvText(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs"
                        />
                      </div>
                    </div>

                    <Button type="submit">
                      <CalendarClock className="h-4 w-4" />
                      Create Schedule &amp; Notify Candidates
                    </Button>
                  </form>
                )}
              </Card>

              <Card className="p-6 space-y-4">
                <h2 className="text-base font-semibold text-slate-900">
                  Scheduled Windows &amp; Re-attempts ({schedules.length})
                </h2>
                <div className="space-y-4">
                  {schedules.map((s) => (
                    <div
                      key={s.id}
                      className="rounded-lg border border-slate-200 p-4 space-y-3"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <Badge
                              variant={
                                s.status === "CANCELLED"
                                  ? "danger"
                                  : s.status === "COMPLETED"
                                    ? "default"
                                    : "info"
                              }
                            >
                              {s.status}
                            </Badge>
                            <span className="text-xs text-slate-500">
                              {s.exam.title}
                            </span>
                          </div>
                          <h3 className="mt-1 font-semibold text-slate-900">
                            {s.title}
                          </h3>
                          <p className="text-xs text-slate-500">
                            {formatDateTime(s.startTime)} — {formatDateTime(s.endTime)}
                          </p>
                        </div>

                        <div className="flex flex-wrap gap-2">
                          {s.status !== "CANCELLED" && s.status !== "COMPLETED" && (
                            <>
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => handleExtendSchedule(s, 30)}
                              >
                                Extend +30m
                              </Button>
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => setConfirmCancelSchId(s.id)}
                              >
                                Cancel Window
                              </Button>
                            </>
                          )}
                        </div>
                      </div>

                      <div className="border-t border-slate-100 pt-3">
                        <p className="text-xs font-medium text-slate-600 mb-2">
                          Eligible Candidates ({s.eligibleCandidates.length})
                        </p>
                        <div className="divide-y divide-slate-100 text-xs">
                          {s.eligibleCandidates.map((ec) => {
                            const userAttempts = s.attempts.filter(
                              (a) => a.userId === ec.userId
                            );
                            const latest = userAttempts[0];
                            return (
                              <div
                                key={ec.userId}
                                className="py-2 flex flex-wrap items-center justify-between gap-2"
                              >
                                <div>
                                  <span className="font-medium text-slate-800">
                                    {ec.user.name}
                                  </span>{" "}
                                  <span className="text-slate-500">
                                    ({ec.user.email}) · Attempts: {userAttempts.length} /{" "}
                                    {ec.maxAttempts}
                                  </span>
                                  {latest?.result && (
                                    <span className="ml-2 font-semibold text-indigo-700">
                                      Latest: {latest.result.obtainedMarks}/
                                      {latest.result.totalMarks}
                                    </span>
                                  )}
                                </div>
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() => handleGrantReattempt(s.id, ec.userId)}
                                >
                                  <RefreshCw className="h-3 w-3" />
                                  Grant Re-attempt
                                </Button>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </Card>
            </div>
          )}
        </>
      )}

      <ConfirmDialog
        open={Boolean(confirmDeleteQId)}
        title="Delete or archive question?"
        description="If this question is already used in any exam, it will be archived instead of permanently deleted."
        confirmLabel="Continue"
        onCancel={() => setConfirmDeleteQId(null)}
        onConfirm={() => {
          const target = confirmDeleteQId;
          setConfirmDeleteQId(null);
          if (target) {
            void handleDeleteQuestion(target).then(() =>
              toast("Question bank updated.", "success")
            );
          }
        }}
      />

      <ConfirmDialog
        open={Boolean(confirmCancelSchId)}
        title="Cancel scheduled exam?"
        description="Eligible candidates will be notified that this exam window has been cancelled."
        confirmLabel="Cancel Schedule"
        onCancel={() => setConfirmCancelSchId(null)}
        onConfirm={() => {
          const target = confirmCancelSchId;
          setConfirmCancelSchId(null);
          if (target) {
            void handleUpdateScheduleStatus(target, "CANCELLED").then(() =>
              toast("Schedule cancelled.", "info")
            );
          }
        }}
      />
    </DashboardShell>
  );
}
