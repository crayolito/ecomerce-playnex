import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { AdminShell } from "@/features/admin/components/admin-shell";
import { getPool } from "@/lib/db/pool";
import { buildThemeStyle, DEFAULT_SNAPSHOT } from "@/lib/theme/emission";
import { getSession } from "@/lib/session/get-session";

type AdminRouteLayoutProps = {
  children: ReactNode;
};

type AdminUserRow = { full_name: string | null; email: string };

export default async function AdminRouteLayout({
  children,
}: AdminRouteLayoutProps) {
  const session = await getSession();
  if (!session) redirect("/login?next=/admin");
  if (session.role !== "admin") redirect("/");

  const { rows } = await getPool().query<AdminUserRow>(
    `SELECT full_name, email::text AS email FROM users WHERE id = $1`,
    [session.userId],
  );
  const row = rows[0];
  if (!row) redirect("/login");

  return (
    <div
      className="flex min-h-full flex-1 flex-col bg-bg text-text"
      style={buildThemeStyle(DEFAULT_SNAPSHOT)}
    >
      <AdminShell user={{ nombre: row.full_name ?? row.email, email: row.email }}>
        {children}
      </AdminShell>
    </div>
  );
}
