"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  CalendarClock,
  Clock,
  FileCheck2,
  Bell,
  PlayCircle,
  BookOpen,
  Award,
} from "lucide-react";
import { DashboardShell, type ShellUser } from "@/components/DashboardShell";
import {
  Alert,
  Badge,
  Button,
  Card,
  DashboardSkeleton,
  EmptyState,
  StatCard,
  StatusBadge,
} from "@/components/ui";
import { formatDateTime } from "@/lib/utils";

interface CandidateSchedule {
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
    _count: { examQuestions: number };
  };
  eligibleCandidates: Array<{ maxAttempts: number }>;
  attempts: Array<{
    id: string;
    attemptNumber: number;
    status: string;
    resultReleased?: boolean;
    startedAt: string;
    expiresAt: string;
    submittedAt: string | null;
    result: {
      id: string;
      totalMarks: number;
      obtainedMarks: number;
      percentage?: number;
      correctCount: number;
      incorrectCount: number;
      unansweredCount: number;
      passed: boolean | null;
      evaluatedAt: string;
    } | null;
  }>;
}

interface NotificationItem {
  id: string;
  title: string;
  message: string;
  isRead: boolean;
  link: string | null;
  createdAt: string;
}

export function CandidateDashboardClient({ user }: { user: ShellUser }) {
  const [activeTab, setActiveTab] = useState("exams");
  const [schedules, setSchedules] = useState<CandidateSchedule[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function loadData() {
    setLoading(true);
    setError(null);
    try {
      const [schedRes, notifRes] = await Promise.all([
        fetch("/api/schedules", { cache: "no-store" }),
        fetch("/api/notifications", { cache: "no-store" }),
      ]);
      if (!schedRes.ok) throw new Error("Failed to load scheduled exams");
      const schedData = await schedRes.json();
      setSchedules(schedData.schedules ?? []);
      if (notifRes.ok) {
        const notifData = await notifRes.json();
        setNotifications(notifData.notifications ?? []);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load dashboard");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    Promise.all([
      fetch("/api/schedules", { cache: "no-store" }),
      fetch("/api/notifications", { cache: "no-store" }),
    ])
      .then(async ([schedRes, notifRes]) => {
        if (!active) return;
        if (!schedRes.ok) throw new Error("Failed to load scheduled exams");
        const schedData = await schedRes.json();
        if (!active) return;
        setSchedules(schedData.schedules ?? []);
        if (notifRes.ok) {
          const notifData = await notifRes.json();
          if (active) setNotifications(notifData.notifications ?? []);
        }
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof Error ? err.message : "Failed to load dashboard");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function markNotificationRead(id?: string) {
    await fetch("/api/notifications", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(id ? { id } : { markAll: true }),
    });
    await loadData();
  }

  const now = new Date();
  const availableNow = schedules.filter((s) => {
    const start = new Date(s.startTime);
    const end = new Date(s.endTime);
    const inProgress = s.attempts.some((a) => a.status === "IN_PROGRESS");
    const maxAttempts = s.eligibleCandidates[0]?.maxAttempts ?? 1;
    const canStart = s.attempts.length < maxAttempts;
    return (
      s.status !== "COMPLETED" &&
      s.status !== "CANCELLED" &&
      start <= now &&
      end >= now &&
      (inProgress || canStart)
    );
  });

  const upcoming = schedules.filter(
    (s) => s.status !== "CANCELLED" && new Date(s.startTime) > now
  );

  const completedAttempts = schedules.flatMap((s) =>
    s.attempts
      .filter((a) => a.status !== "IN_PROGRESS")
      .map((a) => ({ schedule: s, attempt: a }))
  );

  const navItems = [
    { id: "exams", label: "My Exams", icon: <BookOpen className="h-4 w-4" /> },
    { id: "results", label: "Results & History", icon: <Award className="h-4 w-4" /> },
    { id: "notifications", label: "Notifications", icon: <Bell className="h-4 w-4" /> },
  ];

  return (
    <DashboardShell
      user={user}
      navItems={navItems}
      activeTab={activeTab}
      onTabChange={setActiveTab}
      subtitle="Candidate Portal"
    >
      {error && (
        <Alert variant="error">
          <div className="flex items-center justify-between gap-3">
            <span>{error}</span>
            <Button size="sm" variant="outline" onClick={loadData}>
              Retry
            </Button>
          </div>
        </Alert>
      )}

      {loading ? (
        <DashboardSkeleton />
      ) : (
        <>
          {activeTab === "exams" && (
            <div className="space-y-6">
              <div className="grid gap-4 sm:grid-cols-3">
                <StatCard label="Available Now" value={availableNow.length} tone="primary" />
                <StatCard label="Upcoming Exams" value={upcoming.length} />
                <StatCard label="Completed Attempts" value={completedAttempts.length} tone="success" />
              </div>

              <section className="space-y-3">
                <h2 className="text-lg font-semibold text-slate-900">
                  Live &amp; Available Exams
                </h2>
                {availableNow.length === 0 ? (
                  <EmptyState
                    title="No active exams right now"
                    description="Any exam currently within its availability window that you are eligible for will appear here."
                  />
                ) : (
                  <div className="grid gap-4 md:grid-cols-2">
                    {availableNow.map((s) => {
                      const inProgress = s.attempts.find(
                        (a) => a.status === "IN_PROGRESS"
                      );
                      const maxAttempts = s.eligibleCandidates[0]?.maxAttempts ?? 1;
                      return (
                        <Card key={s.id} className="p-5 flex flex-col justify-between gap-4">
                          <div>
                            <div className="flex items-center justify-between gap-2">
                              <Badge variant="success">Live Window</Badge>
                              <span className="text-xs text-slate-500">
                                Attempts: {s.attempts.length} / {maxAttempts}
                              </span>
                            </div>
                            <h3 className="mt-2 text-base font-bold text-slate-900">
                              {s.exam.title}
                            </h3>
                            <p className="text-xs font-medium text-indigo-600">
                              {s.title} · {s.exam.subject}
                            </p>
                            <div className="mt-3 grid grid-cols-2 gap-2 text-xs text-slate-600">
                              <span className="inline-flex items-center gap-1">
                                <Clock className="h-3.5 w-3.5" />
                                {s.exam.durationMinutes} mins
                              </span>
                              <span>
                                {s.exam._count.examQuestions} Qs · {s.exam.totalMarks} marks
                              </span>
                            </div>
                            <p className="mt-2 text-xs text-slate-500">
                              Closes: {formatDateTime(s.endTime)}
                            </p>
                          </div>
                          <Link href={`/exam/${s.id}`}>
                            <Button className="w-full">
                              <PlayCircle className="h-4 w-4" />
                              {inProgress ? "Resume Active Attempt" : "Open Exam Lobby"}
                            </Button>
                          </Link>
                        </Card>
                      );
                    })}
                  </div>
                )}
              </section>

              <section className="space-y-3">
                <h2 className="text-lg font-semibold text-slate-900">Upcoming Schedule</h2>
                {upcoming.length === 0 ? (
                  <EmptyState
                    title="No upcoming exams scheduled"
                    description="Check back later or watch your notifications for newly scheduled assessments."
                  />
                ) : (
                  <div className="space-y-3">
                    {upcoming.map((s) => (
                      <Card
                        key={s.id}
                        className="p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <Badge variant="info">Scheduled</Badge>
                            <span className="text-xs text-slate-500">{s.exam.subject}</span>
                          </div>
                          <h3 className="mt-1 font-semibold text-slate-900">
                            {s.exam.title}
                          </h3>
                          <p className="text-xs text-slate-600">
                            {s.title} · Opens {formatDateTime(s.startTime)} · Duration{" "}
                            {s.exam.durationMinutes} mins
                          </p>
                        </div>
                        <Link href={`/exam/${s.id}`}>
                          <Button variant="outline" size="sm">
                            <CalendarClock className="h-4 w-4" />
                            View Instructions
                          </Button>
                        </Link>
                      </Card>
                    ))}
                  </div>
                )}
              </section>
            </div>
          )}

          {activeTab === "results" && (
            <Card className="p-6">
              <h2 className="text-lg font-semibold text-slate-900">
                Attempt History &amp; Scorecards
              </h2>
              {completedAttempts.length === 0 ? (
                <div className="mt-4">
                  <EmptyState
                    title="No completed attempts yet"
                    description="Once you submit an exam, your automatically evaluated scorecard will appear here."
                  />
                </div>
              ) : (
                <div className="mt-4 overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
                      <tr>
                        <th className="py-3 pr-4">Exam</th>
                        <th className="py-3 pr-4">Schedule</th>
                        <th className="py-3 pr-4">Submitted</th>
                        <th className="py-3 pr-4">Score</th>
                        <th className="py-3 pr-4">Status</th>
                        <th className="py-3 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {completedAttempts.map(({ schedule, attempt }) => (
                        <tr key={attempt.id}>
                          <td className="py-3 pr-4 font-medium text-slate-900">
                            {schedule.exam.title}
                          </td>
                          <td className="py-3 pr-4 text-slate-600">{schedule.title}</td>
                          <td className="py-3 pr-4 text-xs text-slate-500">
                            {attempt.submittedAt
                              ? formatDateTime(attempt.submittedAt)
                              : "—"}
                          </td>
                          <td className="py-3 pr-4 font-semibold text-slate-900">
                            {attempt.resultReleased === false
                              ? "Pending release"
                              : attempt.result
                                ? `${attempt.result.obtainedMarks} / ${attempt.result.totalMarks}`
                                : "Pending"}
                          </td>
                          <td className="py-3 pr-4">
                            {attempt.resultReleased === false ? (
                              <Badge variant="warning">Releases after window</Badge>
                            ) : attempt.result?.passed === true ? (
                              <StatusBadge status="PASS" />
                            ) : attempt.result?.passed === false ? (
                              <StatusBadge status="FAIL" />
                            ) : (
                              <StatusBadge status="EVALUATED" />
                            )}
                          </td>
                          <td className="py-3 text-right">
                            <Link href={`/candidate/results/${attempt.id}`}>
                              <Button variant="outline" size="sm">
                                <FileCheck2 className="h-3.5 w-3.5" />
                                Scorecard
                              </Button>
                            </Link>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          )}

          {activeTab === "notifications" && (
            <Card className="p-6">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-semibold text-slate-900">Notifications</h2>
                {notifications.some((n) => !n.isRead) && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => markNotificationRead()}
                  >
                    Mark all as read
                  </Button>
                )}
              </div>
              {notifications.length === 0 ? (
                <div className="mt-4">
                  <EmptyState
                    title="All caught up"
                    description="Notifications about scheduled exams, time changes, and published results will appear here."
                  />
                </div>
              ) : (
                <div className="mt-4 divide-y divide-slate-100">
                  {notifications.map((n) => (
                    <div
                      key={n.id}
                      className={`py-3.5 px-3 rounded-lg flex items-start justify-between gap-4 ${
                        n.isRead ? "" : "bg-indigo-50/50"
                      }`}
                    >
                      <div>
                        <p className="text-sm font-semibold text-slate-900">{n.title}</p>
                        <p className="mt-0.5 text-sm text-slate-600">{n.message}</p>
                        <p className="mt-1 text-xs text-slate-400">
                          {formatDateTime(n.createdAt)}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {!n.isRead && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => markNotificationRead(n.id)}
                          >
                            Mark read
                          </Button>
                        )}
                        {n.link && (
                          <Link href={n.link}>
                            <Button variant="outline" size="sm">
                              Open
                            </Button>
                          </Link>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          )}
        </>
      )}
    </DashboardShell>
  );
}
