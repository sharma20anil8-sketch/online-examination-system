import { Suspense } from "react";
import { Role } from "@prisma/client";
import { requirePageUser } from "@/lib/auth";
import { ExamRunnerClient } from "@/components/ExamRunnerClient";
import { LoadingState } from "@/components/ui";

async function ExamContent({
  params,
}: {
  params: Promise<{ scheduleId: string }>;
}) {
  await requirePageUser([Role.CANDIDATE]);
  const { scheduleId } = await params;
  return <ExamRunnerClient scheduleId={scheduleId} />;
}

export default function ExamPage({
  params,
}: {
  params: Promise<{ scheduleId: string }>;
}) {
  return (
    <Suspense fallback={<LoadingState label="Preparing examination room..." />}>
      <ExamContent params={params} />
    </Suspense>
  );
}
