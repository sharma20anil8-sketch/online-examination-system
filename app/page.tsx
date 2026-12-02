import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import {
  ShieldCheck,
  Clock,
  CheckCircle2,
  BarChart3,
  GraduationCap,
  ArrowRight,
} from "lucide-react";
import { getCurrentUser, getRoleHomePath } from "@/lib/auth";

async function AuthRedirectCheck() {
  const user = await getCurrentUser();
  if (user) {
    redirect(getRoleHomePath(user.role));
  }
  return null;
}

export default function HomePage() {
  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-50 to-white">
      <Suspense fallback={null}>
        <AuthRedirectCheck />
      </Suspense>

      <header className="border-b border-slate-200 bg-white/80 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#2563EB] text-white">
              <GraduationCap className="h-5 w-5" />
            </div>
            <span className="text-lg font-semibold tracking-tight text-[#0F172A]">
              Online Examination System
            </span>
          </div>
          <div className="flex items-center gap-3">
            <Link
              href="/login"
              className="rounded-lg px-4 py-2 text-sm font-medium text-[#475569] hover:bg-slate-100"
            >
              Sign In
            </Link>
            <Link
              href="/register"
              className="rounded-lg bg-[#2563EB] px-4 py-2 text-sm font-medium text-white hover:bg-[#1D4ED8]"
            >
              Candidate Register
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-24">
        <div className="max-w-3xl">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700">
            Academic Assessment Platform
          </span>
          <h1 className="mt-5 text-4xl font-bold tracking-tight text-slate-900 sm:text-5xl">
            Reliable, server-enforced digital examinations from authoring to scorecards.
          </h1>
          <p className="mt-4 text-lg text-slate-600">
            Create categorized question banks, schedule eligible cohorts, deliver
            distraction-free timed exams with incremental answer recovery, and generate
            instant scorecards and integrity reports.
          </p>
          <div className="mt-8 flex flex-wrap gap-4">
            <Link
              href="/login"
              className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-5 py-3 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700"
            >
              Open Exam Portal
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              href="/register"
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-5 py-3 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              Create Candidate Account
            </Link>
          </div>
        </div>

        <div className="mt-16 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
            <ShieldCheck className="h-6 w-6 text-indigo-600" />
            <h2 className="mt-3 font-semibold text-slate-900">Role-Based Control</h2>
            <p className="mt-1.5 text-sm text-slate-600">
              Dedicated dashboards and server-enforced permissions for Admins, Examiners,
              and Candidates.
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
            <Clock className="h-6 w-6 text-indigo-600" />
            <h2 className="mt-3 font-semibold text-slate-900">Server-Synced Timer</h2>
            <p className="mt-1.5 text-sm text-slate-600">
              Deadlines are persisted server-side with automatic submission and zero lost
              answers on refresh.
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
            <CheckCircle2 className="h-6 w-6 text-indigo-600" />
            <h2 className="mt-3 font-semibold text-slate-900">Instant Evaluation</h2>
            <p className="mt-1.5 text-sm text-slate-600">
              Deterministic MCQ and True/False scoring with configurable negative marking
              and scorecards.
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
            <BarChart3 className="h-6 w-6 text-indigo-600" />
            <h2 className="mt-3 font-semibold text-slate-900">Real-Time Reports</h2>
            <p className="mt-1.5 text-sm text-slate-600">
              Live attempt monitoring, question accuracy breakdowns, and informational
              malpractice review logs.
            </p>
          </div>
        </div>
      </main>
    </div>
  );
}
