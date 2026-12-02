import { Suspense } from "react";
import { Role } from "@prisma/client";
import { requirePageUser } from "@/lib/auth";
import { ExaminerDashboardClient } from "@/components/ExaminerDashboardClient";
import { LoadingState } from "@/components/ui";

async function ExaminerContent() {
  const user = await requirePageUser([Role.ADMIN, Role.EXAMINER]);
  return <ExaminerDashboardClient user={user} />;
}

export default function ExaminerPage() {
  return (
    <Suspense fallback={<LoadingState label="Verifying examiner session..." />}>
      <ExaminerContent />
    </Suspense>
  );
}
