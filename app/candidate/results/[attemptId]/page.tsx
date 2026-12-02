import { Suspense } from "react";
import { Role } from "@prisma/client";
import { requirePageUser } from "@/lib/auth";
import { ScorecardView } from "@/components/ScorecardView";
import { LoadingState } from "@/components/ui";

async function CandidateResultContent({
  params,
}: {
  params: Promise<{ attemptId: string }>;
}) {
  await requirePageUser([Role.CANDIDATE, Role.EXAMINER, Role.ADMIN]);
  const { attemptId } = await params;
  return <ScorecardView attemptId={attemptId} backHref="/candidate" />;
}

export default function CandidateResultPage({
  params,
}: {
  params: Promise<{ attemptId: string }>;
}) {
  return (
    <Suspense fallback={<LoadingState label="Loading scorecard..." />}>
      <CandidateResultContent params={params} />
    </Suspense>
  );
}
