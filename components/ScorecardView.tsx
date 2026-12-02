"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  CheckCircle2,
  XCircle,
  MinusCircle,
  AlertTriangle,
  Award,
  Printer,
} from "lucide-react";
import { Alert, Badge, Button, Card, LoadingState } from "@/components/ui";
import { formatDateTime } from "@/lib/utils";

interface ScorecardOption {
  id: string;
  text: string;
}

interface ScorecardData {
  attemptId: string;
  attemptNumber: number;
  status: string;
  startedAt: string;
  submittedAt: string | null;
  isFlagged: boolean;
  flagStatus: string;
  flagReviewNote: string | null;
  candidate: { id: string; name: string; email: string };
  exam: {
    id: string;
    title: string;
    subject: string;
    durationMinutes: number;
    passMarks: number | null;
    negativeMarkingEnabled: boolean;
    allowAnswerReview: boolean;
  };
  schedule: { id: string; title: string };
  result: {
    totalMarks: number;
    obtainedMarks: number;
    percentage: number;
    correctCount: number;
    incorrectCount: number;
    unansweredCount: number;
    passed: boolean | null;
    evaluatedAt: string;
  };
  breakdown: Array<{
    questionId: string;
    statement: string;
    type: string;
    options: ScorecardOption[];
    correctOptionId: string;
    selectedOptionId: string | null;
    isCorrect: boolean;
    marks: number;
    negativeMarks: number;
    awardedMarks: number;
    category: string;
  }>;
  flaggedEvents: Array<{
    id: string;
    eventType: string;
    createdAt: string;
    clientTime: string | null;
    details: Record<string, unknown> | null;
  }>;
}

export function ScorecardView({
  attemptId,
  backHref,
}: {
  attemptId: string;
  backHref: string;
}) {
  const [scorecard, setScorecard] = useState<ScorecardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch(`/api/results/${attemptId}`, { cache: "no-store" })
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error ?? "Failed to load scorecard");
        }
        setScorecard(data.scorecard);
      })
      .catch((err) => setError(err instanceof Error ? err.message : "Error"))
      .finally(() => setLoading(false));
  }, [attemptId]);

  if (loading) {
    return (
      <div className="mx-auto max-w-5xl p-6">
        <LoadingState label="Loading evaluation scorecard..." />
      </div>
    );
  }

  if (error || !scorecard) {
    return (
      <div className="mx-auto max-w-4xl p-6 space-y-4">
        <Link
          href={backHref}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-indigo-600 hover:underline"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Dashboard
        </Link>
        <Alert variant="warning">{error ?? "Scorecard unavailable"}</Alert>
      </div>
    );
  }

  const pct =
    scorecard.result.percentage ??
    (scorecard.result.totalMarks > 0
      ? Math.round(
          (scorecard.result.obtainedMarks / scorecard.result.totalMarks) * 1000
        ) / 10
      : 0);

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-3 py-6 sm:px-6 sm:py-8">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link
          href={backHref}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-indigo-600 hover:underline"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Dashboard
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="info">Attempt #{scorecard.attemptNumber}</Badge>
          <Badge variant={scorecard.status === "AUTO_SUBMITTED" ? "warning" : "default"}>
            {scorecard.status.replace("_", " ")}
          </Badge>
          <Button
            variant="outline"
            size="sm"
            onClick={() => window.print()}
          >
            <Printer className="h-4 w-4" />
            Download / Print PDF
          </Button>
        </div>
      </div>

      <Card className="p-5 sm:p-6">
        <div className="flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-indigo-600">
              Official Evaluation Scorecard
            </p>
            <h1 className="mt-1 text-2xl font-bold text-slate-900">
              {scorecard.exam.title}
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              {scorecard.schedule.title} · {scorecard.exam.subject}
            </p>
            <div className="mt-3 text-xs text-slate-500 space-y-0.5">
              <p>
                Candidate:{" "}
                <span className="font-medium text-slate-800">
                  {scorecard.candidate.name}
                </span>{" "}
                ({scorecard.candidate.email}) · ID: {scorecard.candidate.id.slice(0, 8)}
              </p>
              {scorecard.submittedAt && (
                <p>Submitted: {formatDateTime(scorecard.submittedAt)}</p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-4 rounded-xl border border-slate-200 bg-slate-50 px-5 py-4">
            <Award className="h-9 w-9 text-indigo-600" />
            <div>
              <div className="text-2xl font-bold text-slate-900">
                {scorecard.result.obtainedMarks} / {scorecard.result.totalMarks}
              </div>
              <div className="flex items-center gap-2 mt-1">
                <span className="text-xs font-medium text-slate-600">{pct}%</span>
                {scorecard.result.passed !== null && (
                  <Badge variant={scorecard.result.passed ? "success" : "danger"}>
                    {scorecard.result.passed ? "PASS" : "FAIL"}
                  </Badge>
                )}
              </div>
            </div>
          </div>
        </div>

        <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-4 border-t border-slate-100 pt-5">
          <div className="rounded-lg bg-emerald-50/70 p-3">
            <p className="text-xs font-medium text-emerald-700">Correct</p>
            <p className="mt-1 text-xl font-bold text-emerald-900">
              {scorecard.result.correctCount}
            </p>
          </div>
          <div className="rounded-lg bg-rose-50/70 p-3">
            <p className="text-xs font-medium text-rose-700">Incorrect</p>
            <p className="mt-1 text-xl font-bold text-rose-900">
              {scorecard.result.incorrectCount}
            </p>
          </div>
          <div className="rounded-lg bg-slate-100 p-3">
            <p className="text-xs font-medium text-slate-600">Unanswered</p>
            <p className="mt-1 text-xl font-bold text-slate-900">
              {scorecard.result.unansweredCount}
            </p>
          </div>
          <div className="rounded-lg bg-indigo-50/70 p-3">
            <p className="text-xs font-medium text-indigo-700">Pass Threshold</p>
            <p className="mt-1 text-xl font-bold text-indigo-900">
              {scorecard.exam.passMarks !== null ? scorecard.exam.passMarks : "N/A"}
            </p>
          </div>
        </div>
      </Card>

      {scorecard.flaggedEvents.length > 0 && (
        <Card className="p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-amber-800">
              <AlertTriangle className="h-5 w-5" />
              <h2 className="font-semibold">
                Flagged Activity Signals ({scorecard.flaggedEvents.length})
              </h2>
            </div>
            <Badge variant="warning">{scorecard.flagStatus}</Badge>
          </div>
          <p className="mt-1 text-xs text-slate-600">
            Indicators requiring human review — never automatic proof of misconduct.
          </p>
          {scorecard.flagReviewNote && (
            <p className="mt-2 rounded bg-slate-50 px-3 py-2 text-xs text-slate-700">
              Review note: {scorecard.flagReviewNote}
            </p>
          )}
          <div className="mt-3 divide-y divide-slate-100 text-xs">
            {scorecard.flaggedEvents.map((ev) => (
              <div key={ev.id} className="flex items-center justify-between py-2">
                <Badge variant="warning">{ev.eventType}</Badge>
                <span className="text-slate-500">{formatDateTime(ev.createdAt)}</span>
              </div>
            ))}
          </div>
        </Card>
      )}

      <Card className="p-5 sm:p-6">
        <h2 className="text-lg font-semibold text-slate-900">Question-by-Question Review</h2>
        {scorecard.breakdown.length === 0 ? (
          <p className="mt-3 text-sm text-slate-600">
            Answer review is disabled for this exam by the examiner.
          </p>
        ) : (
          <div className="mt-4 space-y-4">
            {scorecard.breakdown.map((item, idx) => (
              <div
                key={item.questionId}
                className="rounded-lg border border-slate-200 p-4 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 text-xs text-slate-500">
                      <span className="font-semibold text-slate-800">Q{idx + 1}</span>
                      <span>·</span>
                      <span>{item.category}</span>
                    </div>
                    <p className="text-sm font-medium text-slate-900">{item.statement}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    {item.selectedOptionId === null ? (
                      <Badge variant="default">
                        <MinusCircle className="h-3.5 w-3.5" /> Unanswered (0)
                      </Badge>
                    ) : item.isCorrect ? (
                      <Badge variant="success">
                        <CheckCircle2 className="h-3.5 w-3.5" /> +{item.awardedMarks}
                      </Badge>
                    ) : (
                      <Badge variant="danger">
                        <XCircle className="h-3.5 w-3.5" /> {item.awardedMarks}
                      </Badge>
                    )}
                  </div>
                </div>

                <div className="grid gap-2 sm:grid-cols-2">
                  {item.options.map((opt) => {
                    const isCorrectOpt = opt.id === item.correctOptionId;
                    const isSelectedOpt = opt.id === item.selectedOptionId;
                    return (
                      <div
                        key={opt.id}
                        className={`rounded-md border px-3 py-2 text-xs flex items-center justify-between ${
                          isCorrectOpt
                            ? "border-emerald-300 bg-emerald-50 text-emerald-900 font-medium"
                            : isSelectedOpt
                              ? "border-rose-300 bg-rose-50 text-rose-900"
                              : "border-slate-200 bg-white text-slate-700"
                        }`}
                      >
                        <span>{opt.text}</span>
                        {isCorrectOpt && <span className="text-[11px]">Correct</span>}
                        {isSelectedOpt && !isCorrectOpt && (
                          <span className="text-[11px]">Selected</span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
