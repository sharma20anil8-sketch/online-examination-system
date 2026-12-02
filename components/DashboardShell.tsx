"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Bell,
  GraduationCap,
  LogOut,
  CheckCheck,
  Menu,
  X,
} from "lucide-react";
import type { Role } from "@prisma/client";
import { Badge, Button } from "@/components/ui";
import { formatDateTime } from "@/lib/utils";

export interface ShellUser {
  id: string;
  name: string;
  email: string;
  role: Role;
}

export interface NavItem {
  id: string;
  label: string;
  icon: React.ReactNode;
}

interface NotificationItem {
  id: string;
  title: string;
  message: string;
  isRead: boolean;
  link: string | null;
  createdAt: string;
}

export function DashboardShell({
  user,
  navItems,
  activeTab,
  onTabChange,
  subtitle,
  children,
}: {
  user: ShellUser;
  navItems: NavItem[];
  activeTab: string;
  onTabChange: (tabId: string) => void;
  subtitle: string;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [showNotifications, setShowNotifications] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  async function refreshNotifications() {
    try {
      const res = await fetch("/api/notifications", { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      setNotifications(data.notifications ?? []);
      setUnreadCount(data.unreadCount ?? 0);
    } catch {
      // Ignore transient polling failures
    }
  }

  useEffect(() => {
    let active = true;
    fetch("/api/notifications", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data) return;
        setNotifications(data.notifications ?? []);
        setUnreadCount(data.unreadCount ?? 0);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  async function markAllRead() {
    await fetch("/api/notifications", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ markAll: true }),
    });
    await refreshNotifications();
  }

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  const roleBadgeVariant =
    user.role === "ADMIN"
      ? "purple"
      : user.role === "EXAMINER"
        ? "info"
        : "success";

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC]">
      <header className="sticky top-0 z-30 border-b border-[#E2E8F0] bg-white">
        <div className="mx-auto flex h-16 max-w-[1200px] items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-[#475569] hover:bg-slate-100 md:hidden"
              aria-label="Open navigation menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#2563EB] text-white">
              <GraduationCap className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-semibold tracking-tight text-[#0F172A]">
                  OES Platform
                </span>
                <Badge variant={roleBadgeVariant}>{user.role}</Badge>
              </div>
              <p className="hidden text-xs text-[#475569] sm:block">{subtitle}</p>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            <div className="relative">
              <button
                type="button"
                onClick={() => setShowNotifications((v) => !v)}
                className="relative min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg border border-[#E2E8F0] text-[#475569] hover:bg-slate-50"
                aria-label="Notifications"
              >
                <Bell className="h-4 w-4" />
                {unreadCount > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#B91C1C] px-1 text-[10px] font-bold text-white">
                    {unreadCount}
                  </span>
                )}
              </button>

              {showNotifications && (
                <div className="absolute right-0 mt-2 w-80 sm:w-96 rounded-lg border border-[#E2E8F0] bg-white shadow-lg z-50">
                  <div className="flex items-center justify-between border-b border-[#E2E8F0] px-4 py-3">
                    <span className="text-sm font-semibold text-[#0F172A]">
                      Notifications
                    </span>
                    {unreadCount > 0 && (
                      <button
                        type="button"
                        onClick={markAllRead}
                        className="inline-flex items-center gap-1 text-xs font-medium text-[#2563EB] hover:underline"
                      >
                        <CheckCheck className="h-3.5 w-3.5" />
                        Mark all read
                      </button>
                    )}
                  </div>
                  <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
                    {notifications.length === 0 ? (
                      <p className="px-4 py-8 text-center text-xs text-[#475569]">
                        No notifications yet.
                      </p>
                    ) : (
                      notifications.map((n) => (
                        <div
                          key={n.id}
                          className={`px-4 py-3 text-xs ${
                            n.isRead ? "bg-white" : "bg-[#EFF6FF]"
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <p className="font-semibold text-[#0F172A]">{n.title}</p>
                            {!n.isRead && (
                              <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-[#2563EB]" />
                            )}
                          </div>
                          <p className="mt-1 text-[#475569]">{n.message}</p>
                          <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-400">
                            <span>{formatDateTime(n.createdAt)}</span>
                            {n.link && (
                              <Link
                                href={n.link}
                                onClick={() => setShowNotifications(false)}
                                className="font-medium text-[#2563EB] hover:underline"
                              >
                                Open
                              </Link>
                            )}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            <div className="hidden text-right sm:block">
              <p className="text-sm font-medium text-[#0F172A]">{user.name}</p>
              <p className="text-xs text-[#475569]">{user.email}</p>
            </div>

            <Button variant="outline" size="sm" onClick={handleLogout}>
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Logout</span>
            </Button>
          </div>
        </div>
      </header>

      {/* Mobile slide-over sheet (Design Doc Section 3.1, 11) */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <div
            className="fixed inset-0 bg-slate-900/50"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside
            aria-label="Mobile navigation"
            className="relative z-10 flex w-72 max-w-[80vw] flex-col bg-white p-4 shadow-lg"
          >
            <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-3">
              <span className="font-semibold text-[#0F172A]">Navigation</span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close navigation menu"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-[#475569] hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="mt-4 space-y-1">
              {navItems.map((item) => {
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onTabChange(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`flex w-full min-h-[44px] items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
                      active
                        ? "bg-[#EFF6FF] text-[#2563EB]"
                        : "text-[#475569] hover:bg-slate-100 hover:text-[#0F172A]"
                    }`}
                  >
                    {item.icon}
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      <div className="mx-auto flex w-full max-w-[1200px] flex-1 gap-6 px-4 py-6 sm:px-6">
        {/* Tablet icon-rail (md) + Desktop 240px sidebar (lg) */}
        <aside
          aria-label="Primary navigation"
          className="hidden md:block md:w-16 lg:w-60 shrink-0 self-start rounded-lg border border-[#E2E8F0] bg-white p-2 lg:p-3"
        >
          <nav className="space-y-1">
            {navItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  title={item.label}
                  onClick={() => onTabChange(item.id)}
                  className={`flex w-full min-h-[40px] items-center justify-center lg:justify-start gap-2.5 rounded-lg px-2.5 lg:px-3 py-2 text-sm font-medium transition-colors ${
                    active
                      ? "bg-[#EFF6FF] text-[#2563EB]"
                      : "text-[#475569] hover:bg-slate-100 hover:text-[#0F172A]"
                  }`}
                >
                  {item.icon}
                  <span className="hidden lg:inline">{item.label}</span>
                </button>
              );
            })}
          </nav>
        </aside>

        <main className="min-w-0 flex-1 space-y-6">{children}</main>
      </div>
    </div>
  );
}
