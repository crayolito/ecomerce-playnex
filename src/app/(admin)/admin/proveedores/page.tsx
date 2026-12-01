import { Suspense } from "react";
import { AdminProveedoresView } from "@/features/admin/components/admin-proveedores-view";
import { ADMIN_PAGE_CLASS } from "@/features/admin/lib/admin-ui";

export default function AdminProveedoresPage() {
  return (
    <Suspense
      fallback={
        <div className={ADMIN_PAGE_CLASS} aria-busy="true">
          <div className="h-8 w-48 animate-pulse rounded-lg bg-surface" />
          <div className="h-64 animate-pulse rounded-xl bg-surface" />
        </div>
      }
    >
      <AdminProveedoresView />
    </Suspense>
  );
}
