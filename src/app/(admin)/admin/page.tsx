import { Suspense } from "react";
import { AdminDashboard } from "@/features/admin/components/admin-dashboard";
import { ADMIN_PAGE_CLASS } from "@/features/admin/lib/admin-ui";

function AdminFallback() {
  return (
    <div className={ADMIN_PAGE_CLASS} aria-busy="true">
      <div className="h-8 w-48 animate-pulse rounded-lg bg-surface" />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="h-28 animate-pulse rounded-xl bg-surface" />
        ))}
      </div>
    </div>
  );
}

export default function AdminHomePage() {
  return (
    <Suspense fallback={<AdminFallback />}>
      <AdminDashboard />
    </Suspense>
  );
}
