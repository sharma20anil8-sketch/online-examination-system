"use client";

import React from "react";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Clock,
  FileEdit,
  Info,
  Loader2,
  XCircle,
} from "lucide-react";
import { cn } from "@/lib/utils";

export function Card({
  className,
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        "rounded-lg border border-[#E2E8F0] bg-white",
        className
      )}
    >
      {children}
    </div>
  );
}

export function StatCard({
  label,
  value,
  hint,
  tone = "default",
}: {
  label: string;
  value: React.ReactNode;
  hint?: string;
  tone?: "default" | "primary" | "success" | "warning";
}) {
  const toneText =
    tone === "primary"
      ? "text-[#2563EB]"
      : tone === "success"
        ? "text-[#15803D]"
        : tone === "warning"
          ? "text-[#B45309]"
          : "text-[#0F172A]";
  return (
    <Card className="p-4 sm:p-5">
      <p className="text-xs font-medium text-[#475569]">{label}</p>
      <p className={cn("mt-1.5 text-2xl font-semibold tabular-nums", toneText)}>
        {value}
      </p>
      {hint && <p className="mt-1 text-xs text-[#475569]">{hint}</p>}
    </Card>
  );
}

export function Badge({
  variant = "default",
  className,
  children,
}: {
  variant?: "default" | "success" | "warning" | "danger" | "info" | "purple";
  className?: string;
  children: React.ReactNode;
}) {
  const styles: Record<string, string> = {
    default: "bg-slate-100 text-slate-700 border-slate-200",
    success: "bg-[#F0FDF4] text-[#15803D] border-green-200",
    warning: "bg-[#FFFBEB] text-[#B45309] border-amber-200",
    danger: "bg-[#FEF2F2] text-[#B91C1C] border-red-200",
    info: "bg-[#EFF6FF] text-[#2563EB] border-blue-200",
    purple: "bg-purple-50 text-purple-800 border-purple-200",
  };
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium",
        styles[variant],
        className
      )}
    >
      {children}
    </span>
  );
}

export function StatusBadge({ status }: { status: string }) {
  const normalized = status.toUpperCase();
  if (
    normalized === "PUBLISHED" ||
    normalized === "PASS" ||
    normalized === "PASSED" ||
    normalized === "ACTIVE" ||
    normalized === "REVIEWED"
  ) {
    return (
      <Badge variant="success">
        <CheckCircle2 className="h-3 w-3" />
        {status}
      </Badge>
    );
  }
  if (normalized === "ONGOING" || normalized === "SCHEDULED" || normalized === "EVALUATED") {
    return (
      <Badge variant="info">
        <Clock className="h-3 w-3" />
        {status}
      </Badge>
    );
  }
  if (
    normalized === "FLAGGED" ||
    normalized === "PENDING" ||
    normalized === "AUTO_SUBMITTED" ||
    normalized === "ARCHIVED"
  ) {
    return (
      <Badge variant="warning">
        <AlertTriangle className="h-3 w-3" />
        {status.replace("_", " ")}
      </Badge>
    );
  }
  if (
    normalized === "CANCELLED" ||
    normalized === "FAIL" ||
    normalized === "FAILED" ||
    normalized === "DEACTIVATED" ||
    normalized === "ESCALATED"
  ) {
    return (
      <Badge variant="danger">
        <XCircle className="h-3 w-3" />
        {status}
      </Badge>
    );
  }
  if (normalized === "DRAFT") {
    return (
      <Badge variant="default">
        <FileEdit className="h-3 w-3" />
        {status}
      </Badge>
    );
  }
  return <Badge variant="default">{status.replace("_", " ")}</Badge>;
}

export function Button({
  variant = "primary",
  size = "md",
  className,
  disabled,
  loading,
  children,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "danger" | "ghost" | "outline";
  size?: "sm" | "md" | "lg";
  loading?: boolean;
}) {
  const variants: Record<string, string> = {
    primary: "bg-[#2563EB] text-white hover:bg-[#1D4ED8]",
    secondary: "bg-[#0F172A] text-white hover:bg-slate-800",
    outline: "border border-[#E2E8F0] bg-white text-[#0F172A] hover:bg-slate-50",
    danger: "bg-[#B91C1C] text-white hover:bg-red-800",
    ghost: "text-[#475569] hover:bg-slate-100 hover:text-[#0F172A]",
  };
  const sizes: Record<string, string> = {
    sm: "min-h-[36px] px-3 py-1.5 text-xs",
    md: "min-h-[40px] px-4 py-2 text-sm",
    lg: "min-h-[44px] px-5 py-2.5 text-base",
  };

  return (
    <button
      disabled={disabled || loading}
      className={cn(
        "inline-flex items-center justify-center gap-2 rounded-lg font-medium transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-50",
        variants[variant],
        sizes[size],
        className
      )}
      {...props}
    >
      {loading && <Loader2 className="h-4 w-4 animate-spin" />}
      {children}
    </button>
  );
}

export function Alert({
  variant = "info",
  title,
  children,
  className,
}: {
  variant?: "info" | "success" | "warning" | "error";
  title?: string;
  children: React.ReactNode;
  className?: string;
}) {
  const map = {
    info: {
      box: "border-blue-200 bg-[#EFF6FF] text-blue-950",
      icon: <Info className="h-4 w-4 shrink-0 text-[#2563EB]" />,
    },
    success: {
      box: "border-green-200 bg-[#F0FDF4] text-green-950",
      icon: <CheckCircle2 className="h-4 w-4 shrink-0 text-[#15803D]" />,
    },
    warning: {
      box: "border-amber-200 bg-[#FFFBEB] text-amber-950",
      icon: <AlertTriangle className="h-4 w-4 shrink-0 text-[#B45309]" />,
    },
    error: {
      box: "border-red-200 bg-[#FEF2F2] text-red-950",
      icon: <AlertCircle className="h-4 w-4 shrink-0 text-[#B91C1C]" />,
    },
  };

  return (
    <div
      role={variant === "error" ? "alert" : "status"}
      className={cn(
        "flex items-start gap-3 rounded-lg border px-4 py-3 text-sm",
        map[variant].box,
        className
      )}
    >
      <div className="mt-0.5">{map[variant].icon}</div>
      <div className="flex-1 min-w-0">
        {title && <div className="font-semibold">{title}</div>}
        <div>{children}</div>
      </div>
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn("animate-pulse rounded-lg bg-slate-200/80", className)}
    />
  );
}

export function DashboardSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading content">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Skeleton className="h-24" />
        <Skeleton className="h-24" />
        <Skeleton className="h-24" />
        <Skeleton className="h-24" />
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <Skeleton className="h-64" />
        <Skeleton className="h-64" />
      </div>
    </div>
  );
}

export function LoadingState({ label = "Loading..." }: { label?: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-14 text-[#475569]">
      <Loader2 className="h-7 w-7 animate-spin text-[#2563EB]" />
      <p className="text-sm font-medium">{label}</p>
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-[#E2E8F0] bg-slate-50/70 px-6 py-12 text-center">
      <h3 className="text-base font-semibold text-[#0F172A]">{title}</h3>
      <p className="mt-1 max-w-md text-sm text-[#475569]">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

/**
 * Accessible confirmation dialog for destructive or irreversible actions (Design Doc Section 13).
 * Cancel / Safe button receives default focus.
 */
export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = "Confirm",
  destructive = true,
  loading = false,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  destructive?: boolean;
  loading?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  if (!open) return null;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      onKeyDown={(e) => {
        if (e.key === "Escape" && !loading) onCancel();
      }}
    >
      <Card className="w-full max-w-md p-6 space-y-4 shadow-lg">
        <h2 id="confirm-dialog-title" className="text-lg font-semibold text-[#0F172A]">
          {title}
        </h2>
        <p className="text-sm text-[#475569]">{description}</p>
        <div className="flex justify-end gap-2 pt-2">
          <Button
            type="button"
            variant="outline"
            autoFocus
            disabled={loading}
            onClick={onCancel}
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant={destructive ? "danger" : "primary"}
            loading={loading}
            onClick={onConfirm}
          >
            {confirmLabel}
          </Button>
        </div>
      </Card>
    </div>
  );
}
