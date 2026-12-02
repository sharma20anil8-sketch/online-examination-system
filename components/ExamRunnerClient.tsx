"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Flag,
  HelpCircle,
  LayoutGrid,
  Maximize2,
  Minimize2,
  Send,
  ShieldAlert,
  WifiOff,
  X,
} from "lucide-react";
import { Alert, Badge, Button, Card, LoadingState } from "@/components/ui";
import { useToast } from "@/components/ToastProvider";
import { calculateRemainingFromExpiresAt } from "@/lib/evaluation";
import { formatCountdown, formatDateTime } from "@/lib/utils";

interface ScheduleLobby {
  id: string;
  title: string;
  startTime: string;
  endTime: string;
  status: string;
  exam: {
    id: string;
    title: string;
    description: string | null;
    subject: string;
    instructions: string;
    durationMinutes: number;
    totalMarks: number;
    passMarks: number | null;
    negativeMarkingEnabled: boolean;
    negativeMarkingMode: string;
    uniformNegativeMarks: number;
    requireFullscreen: boolean;
    _count: { examQuestions: number };
  };
  eligibleCandidates: Array<{ maxAttempts: number }>;
  attempts: Array<{
    id: string;
    attemptNumber: number;
    status: string;
    startedAt: string;
    expiresAt: string;
    submittedAt: string | null;
  }>;
}

interface RunnerQuestion {
  questionId: string;
  orderIndex: number;
  statement: string;
  type: "MCQ" | "TRUE_FALSE";
  options: Array<{ id: string; text: string }>;
  difficulty: string;
  marks: number;
  negativeMarks: number;
  category: { name: string; subject: string; topic: string };
}

interface RunnerState {
  id: string;
  scheduleId: string;
  scheduleTitle: string;
  attemptNumber: number;
  status: string;
  startedAt: string;
  expiresAt: string;
  serverNow?: string;
  remainingSeconds: number;
  lastViewedQuestionIndex: number;
  sessionMoved: boolean;
  exam: {
    id: string;
    title: string;
    subject: string;
    instructions: string;
    durationMinutes: number;
    totalMarks: number;
    negativeMarkingEnabled: boolean;
    requireFullscreen: boolean;
  };
  questions: RunnerQuestion[];
  responses: Array<{
    questionId: string;
    selectedOptionId: string | null;
    markedForReview: boolean;
    clientSeq: number;
  }>;
}

type PendingSavePayload = {
  selectedOptionId: string | null;
  markedForReview: boolean;
  clientSeq: number;
  lastViewedQuestionIndex: number;
};

export function ExamRunnerClient({ scheduleId }: { scheduleId: string }) {
  const router = useRouter();
  const { toast } = useToast();
  const [phase, setPhase] = useState<"loading" | "lobby" | "running" | "error">(
    "loading"
  );
  const [lobby, setLobby] = useState<ScheduleLobby | null>(null);
  const [acknowledged, setAcknowledged] = useState(false);
  const [attempt, setAttempt] = useState<RunnerState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);

  const [currentIdx, setCurrentIdx] = useState(0);
  const [visitedIndices, setVisitedIndices] = useState<Set<number>>(new Set([0]));
  const [answers, setAnswers] = useState<
    Record<string, { selectedOptionId: string | null; markedForReview: boolean }>
  >({});
  const [remainingSeconds, setRemainingSeconds] = useState(0);
  const [saveState, setSaveState] = useState<"saved" | "saving" | "unsaved">(
    "saved"
  );
  const [sessionMoved, setSessionMoved] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [warningBanner, setWarningBanner] = useState<{
    text: string;
    isFullscreenExit?: boolean;
  } | null>(null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [confirmSubmit, setConfirmSubmit] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const pendingQueueRef = useRef<Map<string, PendingSavePayload>>(new Map());
  const eventQueueRef = useRef<
    Array<{ eventType: string; clientTime: string; details: Record<string, unknown> }>
  >([]);
  const seqRef = useRef(0);
  const expiresAtRef = useRef<string | null>(null);
  const serverClockOffsetRef = useRef<number>(0);
  const autoSubmitTriggeredRef = useRef(false);
  const fullscreenBlockedLoggedRef = useRef(false);
  const warned5MinRef = useRef(false);
  const warned1MinRef = useRef(false);

  const syncTimerFromServer = useCallback(
    (expiresAt: string, serverNow?: string): number => {
      expiresAtRef.current = expiresAt;
      if (serverNow) {
        const serverMs = Date.parse(serverNow);
        if (Number.isFinite(serverMs)) {
          serverClockOffsetRef.current = serverMs - Date.now();
        }
      }
      const next = calculateRemainingFromExpiresAt(
        expiresAt,
        Date.now(),
        serverClockOffsetRef.current
      );
      setRemainingSeconds(next);
      return next;
    },
    []
  );

  const navigateToQuestion = useCallback((idx: number) => {
    setCurrentIdx(idx);
    setVisitedIndices((prev) => {
      if (prev.has(idx)) return prev;
      const next = new Set(prev);
      next.add(idx);
      return next;
    });
  }, []);

  const loadAttemptState = useCallback(
    async (
      attemptId: string,
      takeover = false,
      options?: { fromRefresh?: boolean; isCancelled?: () => boolean }
    ): Promise<boolean> => {
      const url = takeover
        ? `/api/attempts/${attemptId}?takeover=true`
        : `/api/attempts/${attemptId}`;
      const res = await fetch(url, { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error ?? "Failed to load exam session");
      }
      if (options?.isCancelled?.()) return false;

      const att: RunnerState = data.attempt;
      if (att.status !== "IN_PROGRESS") {
        router.replace(`/candidate/results/${att.id}`);
        return true;
      }

      if (options?.fromRefresh && att.sessionMoved) {
        return false;
      }

      let maxSeq = 0;
      const map: Record<
        string,
        { selectedOptionId: string | null; markedForReview: boolean }
      > = {};
      for (const r of att.responses) {
        map[r.questionId] = {
          selectedOptionId: r.selectedOptionId,
          markedForReview: r.markedForReview,
        };
        if (r.clientSeq > maxSeq) maxSeq = r.clientSeq;
      }

      try {
        const rawBackup = localStorage.getItem(`oes_pending_${att.id}`);
        if (rawBackup) {
          const parsed = JSON.parse(rawBackup) as Record<string, PendingSavePayload>;
          for (const [qId, payload] of Object.entries(parsed)) {
            if (payload.clientSeq > maxSeq) maxSeq = payload.clientSeq;
            map[qId] = {
              selectedOptionId: payload.selectedOptionId,
              markedForReview: payload.markedForReview,
            };
            pendingQueueRef.current.set(qId, payload);
          }
        }
      } catch {
        // Ignore storage errors
      }

      seqRef.current = maxSeq;
      const restoredIdx = Math.min(
        Math.max(0, att.lastViewedQuestionIndex ?? 0),
        Math.max(0, att.questions.length - 1)
      );
      setAttempt(att);
      setAnswers(map);
      setSessionMoved(Boolean(att.sessionMoved));
      setCurrentIdx(restoredIdx);
      setVisitedIndices(new Set([restoredIdx]));
      syncTimerFromServer(att.expiresAt, att.serverNow);
      setPhase("running");

      if (att.responses.length > 0) {
        toast("Your answers were restored.", "info");
      }
      return true;
    },
    [router, syncTimerFromServer, toast]
  );

  useEffect(() => {
    let active = true;
    const isCancelled = () => !active;

    (async () => {
      try {
        const res = await fetch(`/api/schedules/${scheduleId}`, { cache: "no-store" });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error ?? "Unable to load exam schedule");
        }
        if (!active) return;

        const schedule: ScheduleLobby = data.schedule;
        setLobby(schedule);

        const activeAttempt = schedule.attempts.find(
          (a) => a.status === "IN_PROGRESS"
        );
        let hasTabAck = false;
        if (activeAttempt) {
          try {
            hasTabAck =
              sessionStorage.getItem(`oes_ack_attempt_${activeAttempt.id}`) === "1";
          } catch {
            hasTabAck = false;
          }
        }

        if (
          activeAttempt &&
          hasTabAck &&
          schedule.status !== "CANCELLED" &&
          schedule.status !== "COMPLETED"
        ) {
          const restored = await loadAttemptState(activeAttempt.id, false, {
            fromRefresh: true,
            isCancelled,
          });
          if (restored || !active) return;
        }

        if (active) {
          setPhase("lobby");
        }
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : "Failed to load exam");
          setPhase("error");
        }
      }
    })();

    return () => {
      active = false;
    };
  }, [scheduleId, loadAttemptState]);

  async function startOrResumeExam(enterFullscreen: boolean) {
    setStarting(true);
    setError(null);
    let fsBlocked = false;
    try {
      if (enterFullscreen && document.documentElement.requestFullscreen) {
        try {
          await document.documentElement.requestFullscreen();
          setIsFullscreen(Boolean(document.fullscreenElement));
        } catch {
          fsBlocked = true;
        }
      }
      const res = await fetch("/api/attempts/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scheduleId }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error ?? "Unable to start exam");
      }
      try {
        sessionStorage.setItem(`oes_ack_attempt_${data.attemptId}`, "1");
      } catch {
        // Ignore storage errors
      }
      if (fsBlocked && !fullscreenBlockedLoggedRef.current) {
        fullscreenBlockedLoggedRef.current = true;
        await fetch(`/api/attempts/${data.attemptId}/events`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            eventType: "FULLSCREEN_BLOCKED",
            clientTime: new Date().toISOString(),
            details: { reason: "Browser prevented fullscreen" },
          }),
        }).catch(() => undefined);
      }
      await loadAttemptState(data.attemptId, true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to start exam");
    } finally {
      setStarting(false);
    }
  }

  function persistQueueLocally(attemptId: string) {
    try {
      const obj = Object.fromEntries(pendingQueueRef.current.entries());
      if (Object.keys(obj).length === 0) {
        localStorage.removeItem(`oes_pending_${attemptId}`);
      } else {
        localStorage.setItem(`oes_pending_${attemptId}`, JSON.stringify(obj));
      }
    } catch {
      // Ignore storage errors
    }
  }

  const submitAttempt = useCallback(
    async (auto: boolean) => {
      if (!attempt || submitting) return;
      setSubmitting(true);
      try {
        for (const [questionId, payload] of pendingQueueRef.current.entries()) {
          await fetch(`/api/attempts/${attempt.id}/responses`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ questionId, ...payload }),
          }).catch(() => undefined);
        }
        pendingQueueRef.current.clear();
        persistQueueLocally(attempt.id);

        const res = await fetch(`/api/attempts/${attempt.id}/submit`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ auto }),
        });
        if (!res.ok && res.status !== 410) {
          const data = await res.json().catch(() => ({}));
          throw new Error(data.error ?? "Submission failed");
        }
        if (document.fullscreenElement) {
          await document.exitFullscreen().catch(() => undefined);
        }
        try {
          sessionStorage.removeItem(`oes_ack_attempt_${attempt.id}`);
        } catch {
          // Ignore storage errors
        }
        router.replace(`/candidate/results/${attempt.id}`);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to submit");
        setSubmitting(false);
        setConfirmSubmit(false);
      }
    },
    [attempt, router, submitting]
  );

  const persistResponse = useCallback(
    async (attemptId: string, questionId: string, payload: PendingSavePayload) => {
      setSaveState("saving");
      try {
        const res = await fetch(`/api/attempts/${attemptId}/responses`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ questionId, ...payload }),
        });

        if (res.status === 410) {
          await submitAttempt(true);
          return;
        }
        if (res.status === 409) {
          const data = await res.json().catch(() => ({}));
          if (data.sessionMoved) {
            setSessionMoved(true);
            setSaveState("unsaved");
            return;
          }
        }
        if (!res.ok) {
          throw new Error("Save failed");
        }
        const data = await res.json();
        if (typeof data.remainingSeconds === "number") {
          setRemainingSeconds(data.remainingSeconds);
        }
        pendingQueueRef.current.delete(questionId);
        persistQueueLocally(attemptId);
        setSaveState(pendingQueueRef.current.size > 0 ? "saving" : "saved");
      } catch {
        pendingQueueRef.current.set(questionId, payload);
        persistQueueLocally(attemptId);
        setSaveState("unsaved");
      }
    },
    [submitAttempt]
  );

  // Retry pending response & event saves
  useEffect(() => {
    if (phase !== "running" || !attempt) return;
    const flushAll = async () => {
      if (sessionMoved) return;
      for (const [qId, payload] of Array.from(pendingQueueRef.current.entries())) {
        await persistResponse(attempt.id, qId, payload);
      }
      if (eventQueueRef.current.length > 0) {
        const batch = [...eventQueueRef.current];
        eventQueueRef.current = [];
        for (const ev of batch) {
          await fetch(`/api/attempts/${attempt.id}/events`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(ev),
          }).catch(() => {
            eventQueueRef.current.push(ev);
          });
        }
      }
    };
    window.addEventListener("online", flushAll);
    const retryTimer = setInterval(flushAll, 4000);
    return () => {
      window.removeEventListener("online", flushAll);
      clearInterval(retryTimer);
    };
  }, [phase, attempt, sessionMoved, persistResponse]);

  // Wall-clock expiresAt timer + periodic server synchronization (Design Doc Section 7.3)
  useEffect(() => {
    if (phase !== "running" || !attempt) return;

    const updateCountdown = () => {
      const expiry = expiresAtRef.current ?? attempt.expiresAt;
      const next = calculateRemainingFromExpiresAt(
        expiry,
        Date.now(),
        serverClockOffsetRef.current
      );
      setRemainingSeconds(next);

      if (next <= 300 && next > 60 && !warned5MinRef.current) {
        warned5MinRef.current = true;
        toast("5 minutes remaining.", "info");
      }
      if (next <= 60 && next > 0 && !warned1MinRef.current) {
        warned1MinRef.current = true;
        toast("1 minute remaining.", "error");
      }
      if (next <= 0 && !autoSubmitTriggeredRef.current) {
        autoSubmitTriggeredRef.current = true;
        void submitAttempt(true);
      }
    };

    updateCountdown();
    const tick = setInterval(updateCountdown, 1000);
    const onVisibilitySync = () => {
      if (!document.hidden) {
        updateCountdown();
      }
    };
    document.addEventListener("visibilitychange", onVisibilitySync);

    const serverSync = setInterval(async () => {
      try {
        const res = await fetch(`/api/attempts/${attempt.id}`, { cache: "no-store" });
        if (!res.ok) return;
        const data = await res.json();
        if (data.attempt?.status !== "IN_PROGRESS") {
          router.replace(`/candidate/results/${attempt.id}`);
          return;
        }
        if (data.attempt?.sessionMoved) {
          setSessionMoved(true);
        }
        if (typeof data.attempt?.expiresAt === "string") {
          const syncedNext = syncTimerFromServer(
            data.attempt.expiresAt,
            data.attempt.serverNow
          );
          if (syncedNext <= 0 && !autoSubmitTriggeredRef.current) {
            autoSubmitTriggeredRef.current = true;
            void submitAttempt(true);
          }
        }
      } catch {
        // Continue computing from expiresAt until connection recovers
      }
    }, 30000);

    return () => {
      clearInterval(tick);
      clearInterval(serverSync);
      document.removeEventListener("visibilitychange", onVisibilitySync);
    };
  }, [phase, attempt, router, submitAttempt, syncTimerFromServer, toast]);

  // Malpractice signal logging (Section 7.6)
  useEffect(() => {
    if (phase !== "running" || !attempt) return;

    const logSignal = async (
      eventType:
        | "TAB_SWITCH"
        | "PAGE_LEAVE"
        | "COPY_PASTE"
        | "RIGHT_CLICK"
        | "FULLSCREEN_EXIT",
      detail: string
    ) => {
      const clientTime = new Date().toISOString();
      setWarningBanner({
        text: "Leaving or copying from the exam window has been recorded for review.",
        isFullscreenExit: eventType === "FULLSCREEN_EXIT",
      });
      try {
        const res = await fetch(`/api/attempts/${attempt.id}/events`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ eventType, clientTime, details: { detail } }),
        });
        if (!res.ok) throw new Error("queue");
      } catch {
        eventQueueRef.current.push({
          eventType,
          clientTime,
          details: { detail },
        });
      }
    };

    const onVisibility = () => {
      if (document.hidden) {
        void logSignal("TAB_SWITCH", "Document hidden / tab switched");
      }
    };
    const onBlur = () => {
      void logSignal("PAGE_LEAVE", "Window lost focus");
    };
    const onCopyPaste = (e: Event) => {
      e.preventDefault();
      void logSignal("COPY_PASTE", `Blocked ${e.type} attempt`);
    };
    const onContextMenu = (e: Event) => {
      e.preventDefault();
      void logSignal("RIGHT_CLICK", "Blocked context menu");
    };
    const onFullscreenChange = () => {
      const active = Boolean(document.fullscreenElement);
      setIsFullscreen((prev) => {
        if (prev && !active) {
          void logSignal("FULLSCREEN_EXIT", "Exited fullscreen mode");
        }
        return active;
      });
    };

    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("blur", onBlur);
    document.addEventListener("copy", onCopyPaste);
    document.addEventListener("paste", onCopyPaste);
    document.addEventListener("cut", onCopyPaste);
    document.addEventListener("contextmenu", onContextMenu);
    document.addEventListener("fullscreenchange", onFullscreenChange);

    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("blur", onBlur);
      document.removeEventListener("copy", onCopyPaste);
      document.removeEventListener("paste", onCopyPaste);
      document.removeEventListener("cut", onCopyPaste);
      document.removeEventListener("contextmenu", onContextMenu);
      document.removeEventListener("fullscreenchange", onFullscreenChange);
    };
  }, [phase, attempt]);

  const selectOption = useCallback(
    (questionId: string, optionId: string | null) => {
      if (!attempt || sessionMoved) return;
      seqRef.current += 1;
      const prev = answers[questionId] ?? {
        selectedOptionId: null,
        markedForReview: false,
      };
      const next = { ...prev, selectedOptionId: optionId };
      setAnswers((curr) => ({ ...curr, [questionId]: next }));
      void persistResponse(attempt.id, questionId, {
        ...next,
        clientSeq: seqRef.current,
        lastViewedQuestionIndex: currentIdx,
      });
    },
    [answers, attempt, currentIdx, persistResponse, sessionMoved]
  );

  const toggleReview = useCallback(
    (questionId: string) => {
      if (!attempt || sessionMoved) return;
      seqRef.current += 1;
      const prev = answers[questionId] ?? {
        selectedOptionId: null,
        markedForReview: false,
      };
      const next = { ...prev, markedForReview: !prev.markedForReview };
      setAnswers((curr) => ({ ...curr, [questionId]: next }));
      void persistResponse(attempt.id, questionId, {
        ...next,
        clientSeq: seqRef.current,
        lastViewedQuestionIndex: currentIdx,
      });
    },
    [answers, attempt, currentIdx, persistResponse, sessionMoved]
  );

  // Keyboard shortcuts (Design Doc Section 12)
  useEffect(() => {
    if (phase !== "running" || !attempt) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT")
      ) {
        return;
      }
      if (confirmSubmit || showShortcuts || mobileNavOpen) {
        if (e.key === "Escape") {
          setShowShortcuts(false);
          setMobileNavOpen(false);
          if (!submitting) setConfirmSubmit(false);
        }
        return;
      }
      const key = e.key.toLowerCase();
      const q = attempt.questions[currentIdx];
      if (!q) return;

      if (key === "n") {
        e.preventDefault();
        navigateToQuestion(Math.min(attempt.questions.length - 1, currentIdx + 1));
      } else if (key === "p") {
        e.preventDefault();
        navigateToQuestion(Math.max(0, currentIdx - 1));
      } else if (key === "m") {
        e.preventDefault();
        toggleReview(q.questionId);
      } else if (/^[1-6]$/.test(key)) {
        const opt = q.options[Number(key) - 1];
        if (opt) {
          e.preventDefault();
          selectOption(q.questionId, opt.id);
        }
      } else if (e.key === "?") {
        e.preventDefault();
        setShowShortcuts((v) => !v);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    phase,
    attempt,
    currentIdx,
    confirmSubmit,
    showShortcuts,
    mobileNavOpen,
    submitting,
    navigateToQuestion,
    selectOption,
    toggleReview,
  ]);

  async function toggleFullscreen() {
    if (!document.fullscreenElement) {
      await document.documentElement.requestFullscreen?.().catch(() => undefined);
    } else {
      await document.exitFullscreen?.().catch(() => undefined);
    }
    setIsFullscreen(Boolean(document.fullscreenElement));
  }

  if (phase === "loading") {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F8FAFC]">
        <LoadingState label="Preparing secure examination environment..." />
      </div>
    );
  }

  if (phase === "error" || !lobby) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-12 space-y-4">
        <Link
          href="/candidate"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-[#2563EB] hover:underline"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Candidate Dashboard
        </Link>
        <Alert variant="error">{error ?? "Unable to load exam"}</Alert>
      </div>
    );
  }

  if (phase === "lobby") {
    const now = new Date();
    const start = new Date(lobby.startTime);
    const end = new Date(lobby.endTime);
    const inProgressAttempt = lobby.attempts.find(
      (a) => a.status === "IN_PROGRESS" && new Date(a.expiresAt) > now
    );
    const maxAttempts = lobby.eligibleCandidates[0]?.maxAttempts ?? 1;
    const canStartNew =
      lobby.status !== "CANCELLED" &&
      lobby.status !== "COMPLETED" &&
      now >= start &&
      now <= end &&
      lobby.attempts.length < maxAttempts;

    return (
      <div className="min-h-screen bg-[#F8FAFC] px-4 py-8 sm:px-6">
        <div className="mx-auto max-w-3xl space-y-6">
          <Link
            href="/candidate"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-[#2563EB] hover:underline"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to Dashboard
          </Link>

          <Card className="p-5 sm:p-8 space-y-6">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="info">{lobby.exam.subject}</Badge>
                <Badge variant="default">
                  Attempts used: {lobby.attempts.length} / {maxAttempts}
                </Badge>
              </div>
              <h1 className="mt-3 text-2xl font-semibold text-[#0F172A]">
                {lobby.exam.title}
              </h1>
              <p className="mt-1 text-sm text-[#475569]">{lobby.title}</p>
            </div>

            {error && <Alert variant="error">{error}</Alert>}

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                <p className="text-xs text-[#475569]">Duration</p>
                <p className="mt-1 font-semibold text-[#0F172A]">
                  {lobby.exam.durationMinutes} mins
                </p>
              </div>
              <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                <p className="text-xs text-[#475569]">Questions</p>
                <p className="mt-1 font-semibold text-[#0F172A]">
                  {lobby.exam._count.examQuestions}
                </p>
              </div>
              <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                <p className="text-xs text-[#475569]">Total Marks</p>
                <p className="mt-1 font-semibold text-[#0F172A]">
                  {lobby.exam.totalMarks}
                </p>
              </div>
              <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                <p className="text-xs text-[#475569]">Negative Marking</p>
                <p className="mt-1 font-semibold text-[#0F172A]">
                  {lobby.exam.negativeMarkingMode === "OFF" ||
                  !lobby.exam.negativeMarkingEnabled
                    ? "None"
                    : lobby.exam.negativeMarkingMode === "UNIFORM"
                      ? `-${lobby.exam.uniformNegativeMarks}`
                      : "Per Question"}
                </p>
              </div>
            </div>

            <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-4 space-y-2">
              <h2 className="text-sm font-semibold text-[#0F172A]">
                Exam Window &amp; Instructions
              </h2>
              <p className="text-xs text-[#475569]">
                Window: {formatDateTime(lobby.startTime)} —{" "}
                {formatDateTime(lobby.endTime)}
              </p>
              <p className="whitespace-pre-line text-sm text-[#0F172A] pt-1">
                {lobby.exam.instructions}
              </p>
            </div>

            <div className="rounded-lg border border-[#E2E8F0] p-4 space-y-2 text-xs text-[#475569]">
              <p className="font-semibold text-[#0F172A]">
                Pre-Start Requirements Checklist
              </p>
              <ul className="list-disc pl-5 space-y-1">
                <li>
                  Ensure a stable internet connection; temporary drops recover
                  automatically.
                </li>
                <li>
                  Your countdown timer runs on the server and cannot be paused or reset.
                </li>
                <li>
                  Avoid switching tabs, copying text, or exiting fullscreen (logged for
                  human review).
                </li>
              </ul>
            </div>

            {(inProgressAttempt || canStartNew) && (
              <label className="flex items-start gap-3 rounded-lg border border-[#E2E8F0] bg-[#EFF6FF]/60 p-3.5 text-sm text-[#0F172A] cursor-pointer">
                <input
                  type="checkbox"
                  checked={acknowledged}
                  onChange={(e) => setAcknowledged(e.target.checked)}
                  className="mt-0.5 h-4 w-4"
                />
                <span>
                  I have read the exam instructions and understand that the timer is
                  server-enforced.
                </span>
              </label>
            )}

            {inProgressAttempt ? (
              <div className="flex flex-wrap gap-3">
                <Button
                  size="lg"
                  disabled={!acknowledged}
                  loading={starting}
                  onClick={() => startOrResumeExam(lobby.exam.requireFullscreen)}
                >
                  Resume Active Attempt
                </Button>
                <Button
                  size="lg"
                  variant="outline"
                  disabled={!acknowledged}
                  loading={starting}
                  onClick={() => startOrResumeExam(true)}
                >
                  <Maximize2 className="h-4 w-4" />
                  Resume in Fullscreen
                </Button>
              </div>
            ) : canStartNew ? (
              <div className="flex flex-wrap gap-3">
                <Button
                  size="lg"
                  disabled={!acknowledged}
                  loading={starting}
                  onClick={() => startOrResumeExam(true)}
                >
                  <Maximize2 className="h-4 w-4" />
                  Enter Fullscreen &amp; Start Exam
                </Button>
                {!lobby.exam.requireFullscreen && (
                  <Button
                    size="lg"
                    variant="outline"
                    disabled={!acknowledged}
                    loading={starting}
                    onClick={() => startOrResumeExam(false)}
                  >
                    Start Without Fullscreen
                  </Button>
                )}
              </div>
            ) : now < start ? (
              <Alert variant="warning">
                This exam opens on {formatDateTime(lobby.startTime)}. Questions remain
                locked until then.
              </Alert>
            ) : (
              <div className="space-y-3">
                <Alert variant="warning">
                  {lobby.attempts.length >= maxAttempts
                    ? "You have already attempted this exam."
                    : "The scheduled window for this exam has closed."}
                </Alert>
                {lobby.attempts[0] && (
                  <Link href={`/candidate/results/${lobby.attempts[0].id}`}>
                    <Button variant="outline">View Latest Scorecard</Button>
                  </Link>
                )}
              </div>
            )}
          </Card>
        </div>
      </div>
    );
  }

  if (!attempt || attempt.questions.length === 0) {
    return null;
  }

  const currentQ = attempt.questions[currentIdx];
  const currentResp = answers[currentQ.questionId] ?? {
    selectedOptionId: null,
    markedForReview: false,
  };
  const answeredCount = attempt.questions.filter(
    (q) => Boolean(answers[q.questionId]?.selectedOptionId)
  ).length;
  const markedCount = attempt.questions.filter(
    (q) => Boolean(answers[q.questionId]?.markedForReview)
  ).length;
  const answeredAndMarkedCount = attempt.questions.filter(
    (q) =>
      Boolean(answers[q.questionId]?.selectedOptionId) &&
      Boolean(answers[q.questionId]?.markedForReview)
  ).length;

  const timerUrgent = remainingSeconds <= 60;
  const timerWarn = remainingSeconds > 60 && remainingSeconds <= 300;

  const renderNavigatorGrid = (onPick?: () => void) => (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold text-[#0F172A]">
          Question Navigator
        </h2>
        <span className="text-xs text-[#475569]">
          {answeredCount}/{attempt.questions.length}
        </span>
      </div>

      <div className="grid grid-cols-5 gap-2">
        {attempt.questions.map((q, idx) => {
          const resp = answers[q.questionId];
          const isAnswered = Boolean(resp?.selectedOptionId);
          const isMarked = Boolean(resp?.markedForReview);
          const isVisited = visitedIndices.has(idx);
          const isCurrent = idx === currentIdx;

          let btnStyle = "border-[#E2E8F0] bg-white text-[#475569] hover:bg-slate-50";
          if (isAnswered && isMarked) {
            btnStyle = "border-[#2563EB] bg-[#2563EB] text-white font-semibold";
          } else if (isMarked) {
            btnStyle = "border-amber-300 bg-[#FFFBEB] text-[#B45309] font-semibold";
          } else if (isAnswered) {
            btnStyle = "border-[#2563EB] bg-[#2563EB] text-white font-semibold";
          }

          return (
            <button
              key={q.questionId}
              type="button"
              onClick={() => {
                navigateToQuestion(idx);
                onPick?.();
              }}
              aria-label={`Question ${idx + 1}${
                isAnswered ? ", answered" : isVisited ? ", visited" : ", not visited"
              }${isMarked ? ", marked for review" : ""}`}
              className={`relative flex h-11 items-center justify-center rounded-lg border text-xs transition ${btnStyle} ${
                isCurrent ? "ring-2 ring-[#1D4ED8] ring-offset-2" : ""
              }`}
            >
              <span>{idx + 1}</span>
              {isAnswered && !isMarked && (
                <Check className="absolute right-1 top-1 h-2.5 w-2.5" />
              )}
              {isMarked && (
                <Flag
                  className={`absolute right-1 top-1 h-2.5 w-2.5 ${
                    isAnswered ? "text-amber-300" : "text-[#B45309]"
                  }`}
                />
              )}
              {!isAnswered && !isMarked && isVisited && (
                <span className="absolute bottom-1 h-1.5 w-1.5 rounded-full bg-slate-400" />
              )}
            </button>
          );
        })}
      </div>

      <div className="space-y-1.5 border-t border-[#E2E8F0] pt-3 text-xs text-[#475569]">
        <div className="flex items-center gap-2">
          <span className="flex h-4 w-4 items-center justify-center rounded bg-[#2563EB] text-white">
            <Check className="h-2.5 w-2.5" />
          </span>
          <span>Answered ({answeredCount - answeredAndMarkedCount})</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="flex h-4 w-4 items-center justify-center rounded bg-[#2563EB] text-amber-300">
            <Flag className="h-2.5 w-2.5" />
          </span>
          <span>Answered &amp; Marked ({answeredAndMarkedCount})</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="flex h-4 w-4 items-center justify-center rounded border border-amber-300 bg-[#FFFBEB] text-[#B45309]">
            <Flag className="h-2.5 w-2.5" />
          </span>
          <span>Marked Only ({markedCount - answeredAndMarkedCount})</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="h-4 w-4 rounded border border-[#E2E8F0] bg-white" />
          <span>Unanswered ({attempt.questions.length - answeredCount})</span>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC] pb-20 lg:pb-0 select-none overflow-x-hidden">
      {/* Header Bar (Design Doc Section 7.1) */}
      <header className="sticky top-0 z-30 border-b border-[#E2E8F0] bg-white">
        <div className="mx-auto flex max-w-[1200px] items-center justify-between gap-2 px-3 py-3 sm:px-6">
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-sm sm:text-base font-semibold text-[#0F172A]">
              {attempt.exam.title}
            </h1>
            <p className="text-xs text-[#475569]">
              Q{currentIdx + 1} of {attempt.questions.length} · {answeredCount}{" "}
              answered
            </p>
          </div>

          <div
            aria-live="polite"
            className="hidden sm:flex items-center text-xs font-medium px-2"
          >
            {saveState === "saved" && (
              <span className="inline-flex items-center gap-1 text-[#15803D]">
                <CheckCircle2 className="h-3.5 w-3.5" /> All answers saved
              </span>
            )}
            {saveState === "saving" && (
              <span className="text-[#2563EB]">Saving...</span>
            )}
            {saveState === "unsaved" && (
              <span className="inline-flex items-center gap-1 text-[#B45309]">
                <WifiOff className="h-3.5 w-3.5" /> Not saved. Reconnecting...
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <div
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-mono text-sm sm:text-xl font-semibold tabular-nums ${
                timerUrgent
                  ? "border-red-300 bg-[#FEF2F2] text-[#B91C1C] animate-pulse"
                  : timerWarn
                    ? "border-amber-300 bg-[#FFFBEB] text-[#B45309]"
                    : "border-[#E2E8F0] bg-[#F8FAFC] text-[#0F172A]"
              }`}
            >
              <Clock className="h-4 w-4" />
              {formatCountdown(remainingSeconds)}
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setShowShortcuts((v) => !v)}
              title="Keyboard shortcuts (?)"
              aria-label="Keyboard shortcuts"
            >
              <HelpCircle className="h-4 w-4" />
            </Button>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={toggleFullscreen}
              title="Toggle fullscreen"
              aria-label="Toggle fullscreen"
              className="hidden sm:inline-flex"
            >
              {isFullscreen ? (
                <Minimize2 className="h-4 w-4" />
              ) : (
                <Maximize2 className="h-4 w-4" />
              )}
            </Button>

            <Button
              type="button"
              variant="primary"
              size="sm"
              disabled={sessionMoved}
              onClick={() => setConfirmSubmit(true)}
              className="hidden lg:inline-flex"
            >
              <Send className="h-3.5 w-3.5" />
              Submit Exam
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1200px] flex-1 px-3 py-4 sm:px-6 sm:py-6 space-y-4">
        {saveState === "unsaved" && (
          <Alert variant="warning" title="Connection interrupted">
            Your answers are stored locally and will sync automatically when your
            connection returns.
          </Alert>
        )}

        {sessionMoved && (
          <Alert variant="error" title="Session moved to another window">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span>
                This attempt was opened in another tab or device. Writing is paused here
                to prevent conflicts.
              </span>
              <Button
                size="sm"
                variant="outline"
                onClick={() => void loadAttemptState(attempt.id, true)}
              >
                Take Over Here
              </Button>
            </div>
          </Alert>
        )}

        {warningBanner && (
          <Alert variant="warning">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span>{warningBanner.text}</span>
              <div className="flex items-center gap-2">
                {warningBanner.isFullscreenExit && !isFullscreen && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={toggleFullscreen}
                  >
                    Return to fullscreen
                  </Button>
                )}
                <button
                  type="button"
                  onClick={() => setWarningBanner(null)}
                  className="text-xs font-semibold underline"
                >
                  Dismiss
                </button>
              </div>
            </div>
          </Alert>
        )}

        {error && <Alert variant="error">{error}</Alert>}

        <div className="grid gap-6 lg:grid-cols-[1fr_280px]">
          <Card className="p-4 sm:p-6 flex flex-col justify-between space-y-6 min-w-0">
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] pb-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold text-[#2563EB]">
                    Question {currentIdx + 1} of {attempt.questions.length}
                  </span>
                  <Badge variant="default">{currentQ.category.topic}</Badge>
                  <Badge variant="info">{currentQ.difficulty}</Badge>
                </div>
                <div className="flex items-center gap-2 text-xs">
                  <span className="font-semibold text-[#15803D]">
                    +{currentQ.marks} marks
                  </span>
                  {attempt.exam.negativeMarkingEnabled &&
                    currentQ.negativeMarks > 0 && (
                      <span className="font-semibold text-[#B91C1C]">
                        -{currentQ.negativeMarks} wrong
                      </span>
                    )}
                </div>
              </div>

              <p className="text-[16px] leading-[24px] font-normal text-[#0F172A] break-words">
                {currentQ.statement}
              </p>

              <div className="space-y-3" role="radiogroup" aria-label="Answer options">
                {currentQ.options.map((opt, optIdx) => {
                  const selected = currentResp.selectedOptionId === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      disabled={sessionMoved}
                      onClick={() => selectOption(currentQ.questionId, opt.id)}
                      className={`w-full min-h-[48px] rounded-lg border p-3.5 sm:p-4 text-left text-[16px] leading-[24px] transition-all flex items-center gap-3 ${
                        selected
                          ? "border-[#2563EB] bg-[#EFF6FF] ring-2 ring-[#2563EB]/20 text-[#0F172A] font-medium"
                          : "border-[#E2E8F0] bg-white hover:border-slate-300 hover:bg-slate-50 text-[#0F172A]"
                      }`}
                    >
                      <span
                        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-xs font-semibold ${
                          selected
                            ? "border-[#2563EB] bg-[#2563EB] text-white"
                            : "border-[#E2E8F0] bg-[#F8FAFC] text-[#475569]"
                        }`}
                      >
                        {String.fromCharCode(65 + optIdx)}
                      </span>
                      <span className="break-words">{opt.text}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E2E8F0] pt-4">
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant={currentResp.markedForReview ? "secondary" : "outline"}
                  size="sm"
                  disabled={sessionMoved}
                  onClick={() => toggleReview(currentQ.questionId)}
                >
                  <Flag className="h-3.5 w-3.5" />
                  {currentResp.markedForReview ? "Unmark Review" : "Mark for Review"}
                </Button>
                {currentResp.selectedOptionId && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={sessionMoved}
                    onClick={() => selectOption(currentQ.questionId, null)}
                  >
                    Clear Answer
                  </Button>
                )}
              </div>

              <div className="hidden lg:flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={currentIdx === 0}
                  onClick={() => navigateToQuestion(Math.max(0, currentIdx - 1))}
                >
                  <ChevronLeft className="h-4 w-4" />
                  Previous
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  disabled={currentIdx === attempt.questions.length - 1}
                  onClick={() =>
                    navigateToQuestion(
                      Math.min(attempt.questions.length - 1, currentIdx + 1)
                    )
                  }
                >
                  Next
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            </div>
          </Card>

          <Card className="hidden lg:block p-5 self-start">
            {renderNavigatorGrid()}
          </Card>
        </div>
      </main>

      {/* Mobile Fixed Bottom Bar (Design Doc Section 7.1, 11) */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-[#E2E8F0] bg-white px-3 py-2 lg:hidden">
        <div className="mx-auto flex max-w-lg items-center justify-between gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="min-h-[44px]"
            disabled={currentIdx === 0}
            onClick={() => navigateToQuestion(Math.max(0, currentIdx - 1))}
          >
            <ChevronLeft className="h-4 w-4" />
            Prev
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="min-h-[44px]"
            onClick={() => setMobileNavOpen(true)}
          >
            <LayoutGrid className="h-4 w-4" />
            Questions
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="min-h-[44px]"
            disabled={currentIdx === attempt.questions.length - 1}
            onClick={() =>
              navigateToQuestion(
                Math.min(attempt.questions.length - 1, currentIdx + 1)
              )
            }
          >
            Next
            <ChevronRight className="h-4 w-4" />
          </Button>
          <Button
            type="button"
            variant="primary"
            size="sm"
            className="min-h-[44px]"
            disabled={sessionMoved}
            onClick={() => setConfirmSubmit(true)}
          >
            Submit
          </Button>
        </div>
      </div>

      {/* Mobile Question Navigator Bottom Sheet */}
      {mobileNavOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Question navigator"
          className="fixed inset-0 z-50 flex items-end bg-slate-900/50 lg:hidden"
        >
          <div className="w-full rounded-t-xl bg-white p-5 max-h-[80vh] overflow-y-auto space-y-4">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-[#0F172A]">Select Question</span>
              <button
                type="button"
                aria-label="Close navigator"
                onClick={() => setMobileNavOpen(false)}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-[#475569]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {renderNavigatorGrid(() => setMobileNavOpen(false))}
          </div>
        </div>
      )}

      {/* Keyboard Shortcuts Help Dialog (Section 12) */}
      {showShortcuts && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="shortcuts-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
        >
          <Card className="w-full max-w-sm p-5 space-y-3 shadow-lg">
            <div className="flex items-center justify-between">
              <h2 id="shortcuts-title" className="text-base font-semibold text-[#0F172A]">
                Keyboard Shortcuts
              </h2>
              <button
                type="button"
                onClick={() => setShowShortcuts(false)}
                aria-label="Close shortcuts"
                className="rounded p-1 text-[#475569]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <ul className="space-y-2 text-xs text-[#475569]">
              <li className="flex justify-between">
                <span>Next question</span>
                <kbd className="rounded border px-1.5 py-0.5 font-mono">N</kbd>
              </li>
              <li className="flex justify-between">
                <span>Previous question</span>
                <kbd className="rounded border px-1.5 py-0.5 font-mono">P</kbd>
              </li>
              <li className="flex justify-between">
                <span>Mark / unmark for review</span>
                <kbd className="rounded border px-1.5 py-0.5 font-mono">M</kbd>
              </li>
              <li className="flex justify-between">
                <span>Select option A–F</span>
                <kbd className="rounded border px-1.5 py-0.5 font-mono">1–6</kbd>
              </li>
              <li className="flex justify-between">
                <span>Toggle shortcuts help</span>
                <kbd className="rounded border px-1.5 py-0.5 font-mono">?</kbd>
              </li>
            </ul>
          </Card>
        </div>
      )}

      {/* Submit Confirmation Dialog (Section 7.5) */}
      {confirmSubmit && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="submit-dialog-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
        >
          <Card className="w-full max-w-md p-6 space-y-4 shadow-lg">
            <div className="flex items-center gap-3 text-[#0F172A]">
              <ShieldAlert className="h-6 w-6 text-[#2563EB]" />
              <h2 id="submit-dialog-title" className="text-lg font-semibold">
                Confirm Exam Submission
              </h2>
            </div>
            <div className="grid grid-cols-2 gap-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-xs">
              <div>
                <span className="text-[#475569]">Answered:</span>{" "}
                <span className="font-semibold text-[#15803D]">{answeredCount}</span>
              </div>
              <div>
                <span className="text-[#475569]">Unanswered:</span>{" "}
                <span className="font-semibold text-[#0F172A]">
                  {attempt.questions.length - answeredCount}
                </span>
              </div>
              <div>
                <span className="text-[#475569]">Marked:</span>{" "}
                <span className="font-semibold text-[#B45309]">{markedCount}</span>
              </div>
              <div>
                <span className="text-[#475569]">Time left:</span>{" "}
                <span className="font-semibold tabular-nums text-[#0F172A]">
                  {formatCountdown(remainingSeconds)}
                </span>
              </div>
            </div>
            {markedCount > 0 && (
              <Alert variant="warning">
                <span className="inline-flex items-center gap-1">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  You have {markedCount} question(s) marked for review.
                </span>
              </Alert>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                autoFocus
                disabled={submitting}
                onClick={() => setConfirmSubmit(false)}
              >
                Go back
              </Button>
              <Button
                type="button"
                loading={submitting}
                onClick={() => submitAttempt(false)}
              >
                Submit exam
              </Button>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
