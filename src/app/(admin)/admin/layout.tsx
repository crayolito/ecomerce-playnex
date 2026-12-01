import type { ReactNode } from "react";
import { adminMocks } from "../../../../data/admin";
import { AdminGuard } from "@/features/admin/components/admin-guard";
import { AdminSessionProvider } from "@/features/admin/components/admin-session-context";
import { AdminShell } from "@/features/admin/components/admin-shell";

type AdminRouteLayoutProps = {
  children: ReactNode;
};

export default function AdminRouteLayout({ children }: AdminRouteLayoutProps) {
  const { session } = adminMocks;

  return (
    <div className="flex min-h-full flex-1 flex-col bg-bg text-text">
      <AdminSessionProvider user={session.user} theme={session.theme}>
        <AdminGuard>
          <AdminShell>{children}</AdminShell>
        </AdminGuard>
      </AdminSessionProvider>
    </div>
  );
}
