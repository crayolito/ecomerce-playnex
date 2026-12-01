import { Suspense } from "react";
import { AdminEntregasView } from "@/features/admin/components/admin-entregas-view";
import { ADMIN_PAGE_CLASS } from "@/features/admin/lib/admin-ui";

export default function AdminEntregasManualesPage() {
  return (
    <Suspense
      fallback={
        <div className={ADMIN_PAGE_CLASS} aria-busy="true">
          <div className="h-8 w-56 animate-pulse rounded-lg bg-surface" />
          <div className="h-64 animate-pulse rounded-xl bg-surface" />
        </div>
      }
    >
      <AdminEntregasView />
    </Suspense>
  );
}
