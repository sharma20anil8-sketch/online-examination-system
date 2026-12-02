"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Activity,
  ExternalLink,
  Plus,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  Users,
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
import type { Role } from "@prisma/client";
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
  StatusBadge,
} from "@/components/ui";
import { useToast } from "@/components/ToastProvider";
import { formatDateTime } from "@/lib/utils";

interface AdminOverview {
  stats: {
    totalUsers: number;
    activeUsers: number;
    roleCounts: Array<{ role: Role; count: number }>;
    totalQuestions: number;
    totalExams: number;
    totalSchedules: number;
    ongoingSchedules: number;
    scheduledUpcoming: number;
    completedSchedules: number;
    totalEvaluatedAttempts: number;
    averageScorePct: number;
    passRatePct: number;
    allowCandidateSelfRegistration: boolean;
  };
  activeAttempts: Array<{
    id: string;
    startedAt: string;
    expiresAt: string;
    user: { id: string; name: string; email: string };
    schedule: { id: string; title: string; exam: { title: string } };
    _count: { responses: number; activityLogs: number };
  }>;
  recentLogs: Array<{
    id: string;
    eventType: string;
    createdAt: string;
    details: Record<string, unknown> | null;
    user: { id: string; name: string; email: string; role: Role } | null;
    attempt: { id: string; schedule: { title: string } } | null;
  }>;
}

interface ManagedUser {
  id: string;
  name: string;
  email: string;
  role: Role;
  isActive: boolean;
  lockedUntil: string | null;
  createdAt: string;
}

const LOG_EVENT_TYPES = [
  "LOGIN_SUCCESS",
  "LOGIN_FAILED",
  "LOGOUT",
  "USER_CREATED",
  "USER_UPDATED",
  "EXAM_PUBLISHED",
  "EXAM_CLONED",
  "SCHEDULE_CREATED",
  "SCHEDULE_UPDATED",
  "EXAM_STARTED",
  "EXAM_SUBMITTED",
  "EXAM_AUTO_SUBMITTED",
  "TAB_SWITCH",
  "PAGE_LEAVE",
  "COPY_PASTE",
  "RIGHT_CLICK",
  "FULLSCREEN_EXIT",
  "FLAG_REVIEWED",
  "RESULT_ACCESSED",
  "REATTEMPT_GRANTED",
  "POLICY_UPDATED",
];

export function AdminDashboardClient({ user }: { user: ShellUser }) {
  const { toast } = useToast();
  const [activeTab, setActiveTab] = useState("overview");
  const [loading, setLoading] = useState(true);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [confirmDeactivateUser, setConfirmDeactivateUser] =
    useState<ManagedUser | null>(null);
  const [banner, setBanner] = useState<{ type: "success" | "error"; text: string } | null>(
    null
  );

  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [userSearch, setUserSearch] = useState("");
  const [userRoleFilter, setUserRoleFilter] = useState("");
  const [userStatusFilter, setUserStatusFilter] = useState("");

  // Audit log filters (FR-DB-08)
  const [logUserId, setLogUserId] = useState("");
  const [logEventType, setLogEventType] = useState("");
  const [logFrom, setLogFrom] = useState("");
  const [logTo, setLogTo] = useState("");

  // Create user form
  const [newName, setNewName] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newPassword, setNewPassword] = useState("Password123!");
  const [newRole, setNewRole] = useState<Role>("CANDIDATE");

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const logQs = new URLSearchParams();
      if (logUserId) logQs.set("userId", logUserId);
      if (logEventType) logQs.set("eventType", logEventType);
      if (logFrom) logQs.set("from", new Date(logFrom).toISOString());
      if (logTo) logQs.set("to", new Date(logTo).toISOString());

      const [ovRes, usrRes] = await Promise.all([
        fetch(`/api/admin/overview${logQs.toString() ? `?${logQs.toString()}` : ""}`, {
          cache: "no-store",
        }),
        fetch("/api/admin/users", { cache: "no-store" }),
      ]);
      if (ovRes.ok) {
        setOverview(await ovRes.json());
        setLastUpdated(new Date());
      }
      if (usrRes.ok) setUsers((await usrRes.json()).users ?? []);
    } finally {
      setLoading(false);
    }
  }, [logUserId, logEventType, logFrom, logTo]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadAll();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadAll]);

  // Architecture Section 15: Live monitor polled every 15 seconds while viewing overview
  useEffect(() => {
    if (activeTab !== "overview") return;
    const poller = setInterval(() => {
      void fetch("/api/admin/overview", { cache: "no-store" })
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (data) {
            setOverview(data);
            setLastUpdated(new Date());
          }
        })
        .catch(() => undefined);
    }, 15_000);
    return () => clearInterval(poller);
  }, [activeTab]);

  async function handleCreateUser(e: React.FormEvent) {
    e.preventDefault();
    setBanner(null);
    const res = await fetch("/api/admin/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: newName,
        email: newEmail,
        password: newPassword,
        role: newRole,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setBanner({ type: "error", text: data.error ?? "Failed to create user" });
      return;
    }
    setNewName("");
    setNewEmail("");
    setBanner({ type: "success", text: `Account created for ${data.user.email}.` });
    toast(`Account created for ${data.user.email}.`, "success");
    await loadAll();
  }

  async function handleToggleUserActive(u: ManagedUser) {
    setBanner(null);
    const res = await fetch(`/api/admin/users/${u.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isActive: !u.isActive }),
    });
    const data = await res.json();
    if (!res.ok) {
      setBanner({ type: "error", text: data.error ?? "Failed to update user" });
      toast(data.error ?? "Failed to update user", "error");
      return;
    }
    const msg = `${u.name} is now ${data.user.isActive ? "active" : "deactivated"}.`;
    setBanner({ type: "success", text: msg });
    toast(msg, "success");
    await loadAll();
  }

  async function handleChangeRole(u: ManagedUser, role: Role) {
    setBanner(null);
    const res = await fetch(`/api/admin/users/${u.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ role }),
    });
    const data = await res.json();
    if (!res.ok) {
      setBanner({ type: "error", text: data.error ?? "Failed to update role" });
      return;
    }
    setBanner({ type: "success", text: `Updated ${u.name}'s role to ${role}.` });
    await loadAll();
  }

  async function handleToggleSelfRegistration(nextVal: boolean) {
    setBanner(null);
    const res = await fetch("/api/admin/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ allowCandidateSelfRegistration: nextVal }),
    });
    const data = await res.json();
    if (!res.ok) {
      setBanner({ type: "error", text: data.error ?? "Failed to update policy" });
      return;
    }
    setBanner({
      type: "success",
      text: `Candidate self-registration ${
        data.allowCandidateSelfRegistration ? "enabled" : "disabled"
      }.`,
    });
    await loadAll();
  }

  const filteredUsers = users.filter((u) => {
    if (userRoleFilter && u.role !== userRoleFilter) return false;
    if (userStatusFilter === "active" && !u.isActive) return false;
    if (userStatusFilter === "inactive" && u.isActive) return false;
    if (
      userSearch.trim() &&
      !u.name.toLowerCase().includes(userSearch.toLowerCase()) &&
      !u.email.toLowerCase().includes(userSearch.toLowerCase())
    ) {
      return false;
    }
    return true;
  });

  const navItems = [
    { id: "overview", label: "Platform Monitor", icon: <Activity className="h-4 w-4" /> },
    { id: "users", label: "User Management", icon: <Users className="h-4 w-4" /> },
    { id: "policies", label: "Policies & Links", icon: <Settings className="h-4 w-4" /> },
  ];

  return (
    <DashboardShell
      user={user}
      navItems={navItems}
      activeTab={activeTab}
      onTabChange={setActiveTab}
      subtitle="Administrator Control Center"
    >
      {banner && (
        <Alert variant={banner.type === "error" ? "error" : "success"}>
          {banner.text}
        </Alert>
      )}

      {loading ? (
        <DashboardSkeleton />
      ) : (
        <>
          {activeTab === "overview" && overview && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h1 className="text-2xl font-semibold text-[#0F172A]">
                  Platform Overview &amp; Live Monitor
                </h1>
                <div className="flex items-center gap-3">
                  {lastUpdated && (
                    <span className="text-xs text-[#475569]">
                      Last updated: {lastUpdated.toLocaleTimeString()}
                    </span>
                  )}
                  <Button variant="outline" size="sm" onClick={loadAll}>
                    <RefreshCw className="h-3.5 w-3.5" />
                    Refresh
                  </Button>
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <StatCard
                  label="Users (Active / Total)"
                  value={`${overview.stats.activeUsers} / ${overview.stats.totalUsers}`}
                />
                <StatCard
                  label="Exams & Schedules"
                  value={`${overview.stats.totalExams} / ${overview.stats.totalSchedules}`}
                  tone="primary"
                />
                <StatCard
                  label="Ongoing Active Attempts"
                  value={overview.activeAttempts.length}
                  tone="success"
                />
                <StatCard
                  label="Avg Score / Pass Rate"
                  value={`${overview.stats.averageScorePct}% · ${overview.stats.passRatePct}%`}
                />
              </div>

              <div className="grid gap-6 lg:grid-cols-2">
                <Card className="p-6">
                  <h2 className="text-base font-semibold text-slate-900">
                    Accounts &amp; Schedule Breakdown
                  </h2>
                  <div className="mt-4 h-56">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={[
                          ...overview.stats.roleCounts.map((r) => ({
                            label: r.role,
                            count: r.count,
                          })),
                          {
                            label: "LIVE SCH",
                            count: overview.stats.ongoingSchedules,
                          },
                          {
                            label: "UPCOMING",
                            count: overview.stats.scheduledUpcoming,
                          },
                          {
                            label: "COMPLETED",
                            count: overview.stats.completedSchedules,
                          },
                        ]}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                        <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                        <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                        <Tooltip />
                        <Bar dataKey="count" fill="#4f46e5" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </Card>

                <Card className="p-6">
                  <h2 className="text-base font-semibold text-slate-900">
                    Live Ongoing Attempts ({overview.activeAttempts.length})
                  </h2>
                  {overview.activeAttempts.length === 0 ? (
                    <div className="mt-4">
                      <EmptyState
                        title="No active exam sessions"
                        description="Candidates currently writing an exam appear here in real time."
                      />
                    </div>
                  ) : (
                    <div className="mt-3 overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-slate-200 uppercase text-slate-500">
                          <tr>
                            <th className="py-2 pr-3">Candidate</th>
                            <th className="py-2 pr-3">Exam</th>
                            <th className="py-2 pr-3">Saved</th>
                            <th className="py-2 pr-3">Flags</th>
                            <th className="py-2">Deadline</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {overview.activeAttempts.map((att) => (
                            <tr key={att.id}>
                              <td className="py-2 pr-3 font-medium text-slate-900">
                                {att.user.name}
                              </td>
                              <td className="py-2 pr-3 text-slate-600">
                                {att.schedule.exam.title}
                              </td>
                              <td className="py-2 pr-3">{att._count.responses}</td>
                              <td className="py-2 pr-3">{att._count.activityLogs}</td>
                              <td className="py-2 text-slate-500">
                                {formatDateTime(att.expiresAt)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </Card>
              </div>

              <Card className="p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="text-base font-semibold text-slate-900">
                    System Activity &amp; Audit Logs
                  </h2>
                  <div className="flex flex-wrap gap-2">
                    <select
                      value={logUserId}
                      onChange={(e) => setLogUserId(e.target.value)}
                      className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                    >
                      <option value="">All Users</option>
                      {users.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.name} ({u.role})
                        </option>
                      ))}
                    </select>
                    <select
                      value={logEventType}
                      onChange={(e) => setLogEventType(e.target.value)}
                      className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                    >
                      <option value="">All Actions</option>
                      {LOG_EVENT_TYPES.map((et) => (
                        <option key={et} value={et}>
                          {et}
                        </option>
                      ))}
                    </select>
                    <input
                      type="date"
                      value={logFrom}
                      onChange={(e) => setLogFrom(e.target.value)}
                      className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
                    />
                    <input
                      type="date"
                      value={logTo}
                      onChange={(e) => setLogTo(e.target.value)}
                      className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
                    />
                  </div>
                </div>

                {overview.recentLogs.length === 0 ? (
                  <EmptyState
                    title="No matching activity logs"
                    description="Adjust the user, action type, or date filters."
                  />
                ) : (
                  <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 text-xs">
                    {overview.recentLogs.map((log) => (
                      <div
                        key={log.id}
                        className="py-2.5 flex flex-wrap items-center justify-between gap-2"
                      >
                        <div className="flex items-center gap-2">
                          <Badge
                            variant={
                              [
                                "TAB_SWITCH",
                                "PAGE_LEAVE",
                                "COPY_PASTE",
                                "RIGHT_CLICK",
                                "FULLSCREEN_EXIT",
                                "LOGIN_FAILED",
                              ].includes(log.eventType)
                                ? "warning"
                                : "default"
                            }
                          >
                            {log.eventType}
                          </Badge>
                          <span className="font-medium text-slate-800">
                            {log.user?.name ?? "System"}
                          </span>
                          {log.attempt?.schedule.title && (
                            <span className="text-slate-500">
                              · {log.attempt.schedule.title}
                            </span>
                          )}
                        </div>
                        <span className="text-slate-400">
                          {formatDateTime(log.createdAt)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            </div>
          )}

          {activeTab === "users" && (
            <div className="space-y-6">
              <Card className="p-6 space-y-4">
                <h2 className="text-base font-semibold text-slate-900">
                  Create User Account
                </h2>
                <form
                  onSubmit={handleCreateUser}
                  className="grid gap-3 sm:grid-cols-5 items-end"
                >
                  <div>
                    <label className="block text-xs font-medium text-slate-600">
                      Full Name
                    </label>
                    <input
                      type="text"
                      required
                      value={newName}
                      onChange={(e) => setNewName(e.target.value)}
                      placeholder="Full Name"
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600">
                      Email
                    </label>
                    <input
                      type="email"
                      required
                      value={newEmail}
                      onChange={(e) => setNewEmail(e.target.value)}
                      placeholder="user@oes.edu"
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600">
                      Initial Password (letter+number)
                    </label>
                    <input
                      type="text"
                      required
                      minLength={8}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600">
                      Role
                    </label>
                    <select
                      value={newRole}
                      onChange={(e) => setNewRole(e.target.value as Role)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    >
                      <option value="CANDIDATE">CANDIDATE</option>
                      <option value="EXAMINER">EXAMINER</option>
                      <option value="ADMIN">ADMIN</option>
                    </select>
                  </div>
                  <Button type="submit">
                    <Plus className="h-4 w-4" /> Create
                  </Button>
                </form>
              </Card>

              <Card className="p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="text-base font-semibold text-slate-900">
                    All Accounts ({filteredUsers.length})
                  </h2>
                  <div className="flex flex-wrap gap-2">
                    <div className="relative">
                      <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
                      <input
                        type="text"
                        placeholder="Search name or email..."
                        value={userSearch}
                        onChange={(e) => setUserSearch(e.target.value)}
                        className="rounded-lg border border-slate-300 pl-8 pr-3 py-1.5 text-sm"
                      />
                    </div>
                    <select
                      value={userRoleFilter}
                      onChange={(e) => setUserRoleFilter(e.target.value)}
                      className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                    >
                      <option value="">All Roles</option>
                      <option value="ADMIN">ADMIN</option>
                      <option value="EXAMINER">EXAMINER</option>
                      <option value="CANDIDATE">CANDIDATE</option>
                    </select>
                    <select
                      value={userStatusFilter}
                      onChange={(e) => setUserStatusFilter(e.target.value)}
                      className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                    >
                      <option value="">All Statuses</option>
                      <option value="active">Active</option>
                      <option value="inactive">Deactivated</option>
                    </select>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
                      <tr>
                        <th className="py-3 pr-4">Name</th>
                        <th className="py-3 pr-4">Email</th>
                        <th className="py-3 pr-4">Role</th>
                        <th className="py-3 pr-4">Status</th>
                        <th className="py-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredUsers.map((u) => {
                        const isSelf = u.id === user.id;
                        const isLocked =
                          u.lockedUntil && new Date(u.lockedUntil) > new Date();
                        return (
                          <tr key={u.id}>
                            <td className="py-3 pr-4 font-medium text-slate-900">
                              {u.name}
                            </td>
                            <td className="py-3 pr-4 text-slate-600">{u.email}</td>
                            <td className="py-3 pr-4">
                              <select
                                disabled={isSelf}
                                value={u.role}
                                onChange={(e) =>
                                  handleChangeRole(u, e.target.value as Role)
                                }
                                className="rounded border border-slate-300 px-2 py-1 text-xs disabled:opacity-60"
                              >
                                <option value="CANDIDATE">CANDIDATE</option>
                                <option value="EXAMINER">EXAMINER</option>
                                <option value="ADMIN">ADMIN</option>
                              </select>
                            </td>
                            <td className="py-3 pr-4">
                              <div className="flex items-center gap-1.5">
                                <StatusBadge
                                  status={u.isActive ? "Active" : "Deactivated"}
                                />
                                {isLocked && (
                                  <Badge variant="warning">Locked</Badge>
                                )}
                              </div>
                            </td>
                            <td className="py-3 text-right">
                              <Button
                                variant={u.isActive ? "outline" : "primary"}
                                size="sm"
                                disabled={isSelf}
                                onClick={() => {
                                  if (u.isActive) {
                                    setConfirmDeactivateUser(u);
                                  } else {
                                    void handleToggleUserActive(u);
                                  }
                                }}
                              >
                                {u.isActive ? "Deactivate" : "Reactivate"}
                              </Button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </Card>
            </div>
          )}

          {activeTab === "policies" && overview && (
            <div className="space-y-6">
              <Card className="p-6 space-y-4">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-5 w-5 text-indigo-600" />
                  <h2 className="text-base font-semibold text-slate-900">
                    Registration &amp; Platform Policies
                  </h2>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-slate-200 p-4">
                  <div>
                    <p className="font-medium text-slate-900">
                      Candidate Self-Registration
                    </p>
                    <p className="text-xs text-slate-600">
                      Allow new students to register via the public /register page. When
                      disabled, only Administrators can create accounts.
                    </p>
                  </div>
                  <Button
                    variant={
                      overview.stats.allowCandidateSelfRegistration
                        ? "danger"
                        : "primary"
                    }
                    size="sm"
                    onClick={() =>
                      handleToggleSelfRegistration(
                        !overview.stats.allowCandidateSelfRegistration
                      )
                    }
                  >
                    {overview.stats.allowCandidateSelfRegistration
                      ? "Disable Self-Registration"
                      : "Enable Self-Registration"}
                  </Button>
                </div>
              </Card>

              <Card className="p-6 space-y-3">
                <h2 className="text-base font-semibold text-slate-900">
                  Examiner Workbench Access
                </h2>
                <p className="text-sm text-slate-600">
                  Administrators also have full access to the Examiner Workbench for
                  reviewing all question banks, exam analytics, and flagged activity.
                </p>
                <Link href="/examiner">
                  <Button variant="outline">
                    <ExternalLink className="h-4 w-4" />
                    Open Examiner Workbench
                  </Button>
                </Link>
              </Card>
            </div>
          )}
        </>
      )}

      <ConfirmDialog
        open={Boolean(confirmDeactivateUser)}
        title="Deactivate user account?"
        description={
          confirmDeactivateUser
            ? `${confirmDeactivateUser.name} (${confirmDeactivateUser.email}) will immediately lose access and be signed out. Their historical records are retained.`
            : ""
        }
        confirmLabel="Deactivate"
        onCancel={() => setConfirmDeactivateUser(null)}
        onConfirm={() => {
          const target = confirmDeactivateUser;
          setConfirmDeactivateUser(null);
          if (target) void handleToggleUserActive(target);
        }}
      />
    </DashboardShell>
  );
}
