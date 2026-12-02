import { Suspense } from "react";
import { Role } from "@prisma/client";
import { requirePageUser } from "@/lib/auth";
import { AdminDashboardClient } from "@/components/AdminDashboardClient";
import { LoadingState } from "@/components/ui";

async function AdminContent() {
  const user = await requirePageUser([Role.ADMIN]);
  return <AdminDashboardClient user={user} />;
}

export default function AdminPage() {
  return (
    <Suspense fallback={<LoadingState label="Verifying administrator session..." />}>
      <AdminContent />
    </Suspense>
  );
}
