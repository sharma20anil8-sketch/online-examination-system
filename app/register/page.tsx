"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, Eye, EyeOff, GraduationCap, UserPlus, X } from "lucide-react";
import { Alert, Button, Card, LoadingState } from "@/components/ui";

export default function RegisterPage() {
  const router = useRouter();
  const [checkingPolicy, setCheckingPolicy] = useState(true);
  const [selfRegAllowed, setSelfRegAllowed] = useState(true);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    fetch("/api/auth/me")
      .then((r) => r.json())
      .then((data) => {
        setSelfRegAllowed(Boolean(data.allowCandidateSelfRegistration ?? true));
      })
      .catch(() => setSelfRegAllowed(true))
      .finally(() => setCheckingPolicy(false));
  }, []);

  const hasMinLen = password.length >= 8;
  const hasLetter = /[A-Za-z]/.test(password);
  const hasNumber = /[0-9]/.test(password);
  const passwordsMatch =
    confirmPassword.length > 0 && password === confirmPassword;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setFieldErrors({});

    if (password !== confirmPassword) {
      setFieldErrors({ confirmPassword: "Passwords do not match" });
      setError("Passwords do not match");
      return;
    }

    setLoading(true);
    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, email, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.fieldErrors) setFieldErrors(data.fieldErrors);
        setError(data.error ?? "Registration failed");
        return;
      }
      router.push("/candidate");
      router.refresh();
    } catch {
      setError("Network error while registering. Please try again.");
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
            Create account
          </h1>
          <p className="mt-1 text-sm text-[#475569]">
            Register as a candidate to view scheduled exams
          </p>
        </div>

        <Card className="p-6">
          {checkingPolicy ? (
            <LoadingState label="Checking registration policy..." />
          ) : !selfRegAllowed ? (
            <Alert variant="warning" title="Self-registration disabled">
              Candidate self-registration is currently disabled by your institution
              administrator. Please contact an administrator to create your account.
            </Alert>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {error && <Alert variant="error">{error}</Alert>}

              <div>
                <label
                  htmlFor="name"
                  className="block text-sm font-medium text-[#0F172A]"
                >
                  Full Name <span className="text-[#B91C1C]">*</span>
                </label>
                <input
                  id="name"
                  type="text"
                  required
                  minLength={2}
                  autoComplete="name"
                  aria-describedby={fieldErrors.name ? "name-err" : undefined}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Jane Doe"
                  className="mt-1 block w-full min-h-[40px] rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm text-[#0F172A]"
                />
                {fieldErrors.name && (
                  <p id="name-err" className="mt-1 text-xs text-[#B91C1C]">
                    {fieldErrors.name}
                  </p>
                )}
              </div>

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
                  aria-describedby={fieldErrors.email ? "email-err" : undefined}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="jane@oes.edu"
                  className="mt-1 block w-full min-h-[40px] rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm text-[#0F172A]"
                />
                {fieldErrors.email && (
                  <p id="email-err" className="mt-1 text-xs text-[#B91C1C]">
                    {fieldErrors.email}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="password"
                  className="block text-sm font-medium text-[#0F172A]"
                >
                  Password <span className="text-[#B91C1C]">*</span>
                </label>
                <div className="relative mt-1">
                  <input
                    id="password"
                    type={showPassword ? "text" : "password"}
                    required
                    minLength={8}
                    autoComplete="new-password"
                    aria-describedby="password-rules"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="At least 8 characters"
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

                <ul id="password-rules" className="mt-2 space-y-1 text-xs">
                  {[
                    { ok: hasMinLen, label: "At least 8 characters" },
                    { ok: hasLetter, label: "At least one letter" },
                    { ok: hasNumber, label: "At least one number" },
                  ].map((rule) => (
                    <li
                      key={rule.label}
                      className={`flex items-center gap-1.5 ${
                        rule.ok ? "text-[#15803D]" : "text-[#475569]"
                      }`}
                    >
                      {rule.ok ? (
                        <Check className="h-3.5 w-3.5" />
                      ) : (
                        <X className="h-3.5 w-3.5 opacity-50" />
                      )}
                      <span>{rule.label}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div>
                <label
                  htmlFor="confirmPassword"
                  className="block text-sm font-medium text-[#0F172A]"
                >
                  Confirm Password <span className="text-[#B91C1C]">*</span>
                </label>
                <input
                  id="confirmPassword"
                  type={showPassword ? "text" : "password"}
                  required
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter password"
                  className="mt-1 block w-full min-h-[40px] rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm text-[#0F172A]"
                />
                {confirmPassword.length > 0 && !passwordsMatch && (
                  <p className="mt-1 text-xs text-[#B91C1C]">
                    Passwords do not match
                  </p>
                )}
              </div>

              <Button type="submit" loading={loading} className="w-full">
                <UserPlus className="h-4 w-4" />
                Create Candidate Account
              </Button>
            </form>
          )}
        </Card>

        <p className="text-center text-sm text-[#475569]">
          Already have an account?{" "}
          <Link
            href="/login"
            className="font-semibold text-[#2563EB] hover:underline"
          >
            Sign in
          </Link>
        </p>
      </div>
    </div>
  );
}
