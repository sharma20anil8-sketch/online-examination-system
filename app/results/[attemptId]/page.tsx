import { Suspense } from "react";
import { Role } from "@prisma/client";
import { getRoleHomePath, requirePageUser } from "@/lib/auth";
import { ScorecardView } from "@/components/ScorecardView";
import { LoadingState } from "@/components/ui";

async function SharedResultContent({
  params,
}: {
  params: Promise<{ attemptId: string }>;
}) {
  const user = await requirePageUser([Role.ADMIN, Role.EXAMINER, Role.CANDIDATE]);
  const { attemptId } = await params;
  return <ScorecardView attemptId={attemptId} backHref={getRoleHomePath(user.role)} />;
}

export default function SharedResultPage({
  params,
}: {
  params: Promise<{ attemptId: string }>;
}) {
  return (
    <Suspense fallback={<LoadingState label="Loading scorecard..." />}>
      <SharedResultContent params={params} />
    </Suspense>
  );
}
