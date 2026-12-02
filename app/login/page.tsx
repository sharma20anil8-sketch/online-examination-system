"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, GraduationCap, LogIn } from "lucide-react";
import { Alert, Button, Card } from "@/components/ui";

const DEMO_ACCOUNTS = [
  { label: "Admin", email: "admin@oes.edu", password: "Password123!" },
  { label: "Examiner", email: "examiner@oes.edu", password: "Password123!" },
  { label: "Candidate (Alice)", email: "alice@oes.edu", password: "Password123!" },
];

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showResetNotice, setShowResetNotice] = useState(false);
  const [selfRegAllowed, setSelfRegAllowed] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/auth/me")
      .then((r) => r.json())
      .then((d) => setSelfRegAllowed(Boolean(d.allowCandidateSelfRegistration ?? true)))
      .catch(() => undefined);
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Email or password is incorrect.");
        return;
      }
      const role = data.user?.role;
      const dest =
        role === "ADMIN"
          ? "/admin"
          : role === "EXAMINER"
            ? "/examiner"
            : "/candidate";
      router.push(dest);
      router.refresh();
    } catch {
      setError("Network error while signing in. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#F8FAFC] px-4 py-12">
      <div className="w-full max-w-[400px] space-y-6">
        <div className="text-center">
          <Link href="/" className="inline-flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#2563EB] text-white">
              <GraduationCap className="h-6 w-6" />
            </div>
            <span className="text-xl font-semibold text-[#0F172A]">OES Platform</span>
          </Link>
          <h1 className="mt-4 text-[30px] leading-[36px] font-semibold text-[#0F172A]">
            Sign in
          </h1>
          <p className="mt-1 text-sm text-[#475569]">
            Access your examination dashboard
          </p>
        </div>

        <Card className="p-6">
          <form onSubmit={handleSubmit} className="space-y-4">
            {error && <Alert variant="error">{error}</Alert>}

            <div>
              <label
                htmlFor="email"
                className="block text-sm font-medium text-[#0F172A]"
              >
                Email address <span className="text-[#B91C1C]">*</span>
              </label>
              <input
                id="email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@oes.edu"
                className="mt-1 block w-full min-h-[40px] rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm text-[#0F172A]"
              />
            </div>

            <div>
              <div className="flex items-center justify-between">
                <label
                  htmlFor="password"
                  className="block text-sm font-medium text-[#0F172A]"
                >
                  Password <span className="text-[#B91C1C]">*</span>
                </label>
                <button
                  type="button"
                  onClick={() => setShowResetNotice((v) => !v)}
                  className="text-xs font-medium text-[#2563EB] hover:underline"
                >
                  Forgot password?
                </button>
              </div>
              <div className="relative mt-1">
                <input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="block w-full min-h-[40px] rounded-lg border border-[#E2E8F0] pl-3 pr-10 py-2 text-sm text-[#0F172A]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="absolute right-2.5 top-2 rounded p-1 text-[#475569] hover:text-[#0F172A]"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            {showResetNotice && (
              <Alert variant="info">
                Password resets are handled by your institution administrator. Please
                contact your admin to issue a temporary password.
              </Alert>
            )}

            <Button type="submit" loading={loading} className="w-full">
              <LogIn className="h-4 w-4" />
              Sign In
            </Button>
          </form>

          <div className="mt-6 border-t border-[#E2E8F0] pt-4">
            <p className="text-xs font-medium text-[#475569]">
              Seeded Demo Accounts (click to fill)
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              {DEMO_ACCOUNTS.map((acc) => (
                <button
                  key={acc.email}
                  type="button"
                  onClick={() => {
                    setEmail(acc.email);
                    setPassword(acc.password);
                  }}
                  className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1.5 text-xs font-medium text-[#0F172A] hover:bg-[#EFF6FF]"
                >
                  {acc.label}
                </button>
              ))}
            </div>
          </div>
        </Card>

        {selfRegAllowed && (
          <p className="text-center text-sm text-[#475569]">
            New student?{" "}
            <Link
              href="/register"
              className="font-semibold text-[#2563EB] hover:underline"
            >
              Register as Candidate
            </Link>
          </p>
        )}
      </div>
    </div>
  );
}
