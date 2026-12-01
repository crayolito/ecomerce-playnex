import { Suspense } from "react";
import { AdminCustomersView } from "@/features/admin/components/admin-customers-view";
import { ADMIN_PAGE_CLASS } from "@/features/admin/lib/admin-ui";

export default function AdminClientesPage() {
  return (
    <Suspense
      fallback={
        <div className={ADMIN_PAGE_CLASS} aria-busy="true">
          <div className="h-8 w-40 animate-pulse rounded-lg bg-surface" />
          <div className="h-64 animate-pulse rounded-xl bg-surface" />
        </div>
      }
    >
      <AdminCustomersView />
    </Suspense>
  );
}
