import { Suspense, type ReactNode } from "react";
import { redirect } from "next/navigation";
import { getPool } from "@/lib/db/pool";
import { loadAccountSummary } from "@/lib/account/queries/account-summary";
import { resolveUserAvatar } from "@/features/account/lib/user-avatar";
import { loadUserAvatar } from "@/features/account/server/user-avatar";
import { CuentaShell } from "@/features/cuenta/components/cuenta-shell";
import { getCuentaSession } from "@/features/cuenta/lib/current-session";

type CuentaRouteLayoutProps = {
  children: ReactNode;
};

/**
 * Guard de `/cuenta` (AC-P1): sin sesión se redirige a `/login?next=/cuenta`.
 * La lectura de cookies vive dentro de `<Suspense>` (cacheComponents).
 */
export default function CuentaRouteLayout({ children }: CuentaRouteLayoutProps) {
  return (
    <Suspense fallback={<CuentaShellFallback />}>
      <CuentaRouteLayoutBody>{children}</CuentaRouteLayoutBody>
    </Suspense>
  );
}

async function CuentaRouteLayoutBody({ children }: CuentaRouteLayoutProps) {
  const session = await getCuentaSession();
  if (!session) redirect("/login?next=/cuenta");
  if (session.role === "admin") redirect("/admin");

  const pool = getPool();
  const [summary, avatar] = await Promise.all([
    loadAccountSummary(pool, session.userId),
    loadUserAvatar(pool, session.userId),
  ]);
  if (!summary) redirect("/login?next=/cuenta");

  return (
    <CuentaShell
      fullName={summary.fullName}
      email={summary.email}
      avatarSrc={resolveUserAvatar(avatar, session.userId)}
    >
      {children}
    </CuentaShell>
  );
}

function CuentaShellFallback() {
  return (
    <div className="flex min-h-dvh flex-1 bg-bg" aria-busy="true" aria-live="polite">
      <div className="hidden w-64 border-r border-surface lg:block" />
      <div className="flex-1 space-y-4 p-6">
        <div className="h-8 w-48 rounded-md bg-surface" />
        <div className="h-24 w-full rounded-xl bg-surface" />
        <div className="h-24 w-full rounded-xl bg-surface" />
      </div>
    </div>
  );
}
