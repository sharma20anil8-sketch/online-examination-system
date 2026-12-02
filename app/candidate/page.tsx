import { Suspense } from "react";
import { Role } from "@prisma/client";
import { requirePageUser } from "@/lib/auth";
import { CandidateDashboardClient } from "@/components/CandidateDashboardClient";
import { LoadingState } from "@/components/ui";

async function CandidateContent() {
  const user = await requirePageUser([Role.CANDIDATE]);
  return <CandidateDashboardClient user={user} />;
}

export default function CandidatePage() {
  return (
    <Suspense fallback={<LoadingState label="Verifying candidate session..." />}>
      <CandidateContent />
    </Suspense>
  );
}
