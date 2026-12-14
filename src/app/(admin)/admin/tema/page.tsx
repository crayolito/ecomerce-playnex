import { redirect } from "next/navigation";
import {
  listSiteThemeVersions,
  readSiteTheme,
} from "@/features/admin/application/theme";
import { AdminThemeView } from "@/features/admin/components/admin-theme-view";
import { ConfigAlert } from "@/features/admin/components/admin-config-cards";
import { adminDeps } from "@/features/admin/data/admin-runtime";
import { ADMIN_PAGE_CLASS } from "@/features/admin/lib/admin-ui";
import type { ActionErrorShape } from "@/lib/errors/action-error";
import { defaultTitleForCode } from "@/lib/errors/codes";
import { getSession } from "@/lib/session/get-session";

export const dynamic = "force-dynamic";

function ThemeLoadError({ error }: { error: ActionErrorShape["error"] }) {
  return (
    <main data-testid="admin-tema" className={ADMIN_PAGE_CLASS}>
      <h1 className="text-2xl font-semibold tracking-tight text-text sm:text-3xl">
        Tema del sitio
      </h1>
      <ConfigAlert tone="error">
        No se pudo cargar el tema ({error.code}: {defaultTitleForCode(error.code)} · ref.{" "}
        {error.correlationId}).
      </ConfigAlert>
    </main>
  );
}

/**
 * `/admin/tema`: guard en servidor (defensa en profundidad sobre el layout),
 * lectura directa del tema vigente e historial de 50 versiones. La isla cliente
 * recibe DTOs; el documento no se toca desde el cliente.
 */
export default async function AdminThemePage() {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.role !== "admin") redirect("/");

  const deps = adminDeps();
  const [theme, versions] = await Promise.all([
    readSiteTheme(deps, {}),
    listSiteThemeVersions(deps, { limit: 50 }),
  ]);
  if (!theme.ok) return <ThemeLoadError error={theme.error} />;
  if (!versions.ok) return <ThemeLoadError error={versions.error} />;

  return (
    <AdminThemeView
      initialState={theme.data}
      initialVersions={versions.data.versions}
    />
  );
}
