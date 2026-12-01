"use client";

import { useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { canAccessAdmin } from "../lib/can-access-admin";
import { useAdminSession } from "./admin-session-context";

type AdminGuardProps = {
  children: ReactNode;
};

/**
 * Guard de UI mock: si role !== "admin", redirige a /login.
 * No es auth real — solo protege el shell del panel.
 */
export function AdminGuard({ children }: AdminGuardProps) {
  const { role } = useAdminSession();
  const router = useRouter();
  const allowed = canAccessAdmin(role);

  useEffect(() => {
    if (!allowed) {
      router.replace("/login");
    }
  }, [allowed, router]);

  if (!allowed) {
    return (
      <div
        data-testid="admin-guard-redirect"
        className="flex min-h-full flex-1 items-center justify-center bg-bg px-4 text-sm text-muted"
      >
        Redirigiendo al login…
      </div>
    );
  }

  return <>{children}</>;
}
