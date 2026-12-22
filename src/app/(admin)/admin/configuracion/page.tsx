import { redirect } from "next/navigation";
import { getConfigOverview } from "@/features/admin/application/config";
import { catalogCommands } from "@/features/admin/data/catalog-admin-commands";
import { getFraudSettings } from "@/features/admin/application/fraud-settings";
import { AdminConfigView } from "@/features/admin/components/admin-config-view";
import { listFxRatesAction } from "@/features/admin/actions/fx-actions";
import { fxFreshness } from "@/features/admin/lib/fx-freshness";
import { ConfigAlert } from "@/features/admin/components/admin-config-cards";
import { adminDeps } from "@/features/admin/data/admin-runtime";
import { fraudSettingsAdapter } from "@/features/admin/infra/fraud-settings-adapter";
import { ADMIN_PAGE_CLASS } from "@/features/admin/lib/admin-ui";
import type { ActionErrorShape } from "@/lib/errors/action-error";
import { defaultTitleForCode } from "@/lib/errors/codes";
import { getSession } from "@/lib/session/get-session";

export const dynamic = "force-dynamic";

function ConfigLoadError({ error }: { error: ActionErrorShape["error"] }) {
  return (
    <main data-testid="admin-configuracion" className={ADMIN_PAGE_CLASS}>
      <h1 className="text-2xl font-semibold tracking-tight text-text sm:text-3xl">Configuración</h1>
      <ConfigAlert tone="error">
        No se pudo cargar la configuración ({error.code}: {defaultTitleForCode(error.code)} · ref. {error.correlationId}).
      </ConfigAlert>
    </main>
  );
}

/**
 * `/admin/configuracion` (AC-CFG-1..7). Authz en servidor (defensa en profundidad
 * sobre el layout) y errores inline sin datos del pool ni internals.
 */
export default async function AdminConfiguracionPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.role !== "admin") redirect("/");

  const deps = adminDeps();
  const overview = await getConfigOverview(deps);
  if (!overview.ok) return <ConfigLoadError error={overview.error} />;

  const fraud = await getFraudSettings(deps, fraudSettingsAdapter);
  if (!fraud.ok) return <ConfigLoadError error={fraud.error} />;

  const prices = await catalogCommands(deps).readSettings();
  const fxRates = await listFxRatesAction();
  const fx = overview.data.fx;
  const fxCurrent = fx
    ? { rate: fx.rate, createdAt: fx.createdAt, freshness: fxFreshness(fx.createdAt, new Date()) }
    : null;
  const fxHistory = fxRates.ok
    ? fxRates.data.map((row) => ({ id: row.id, rate: row.rate, note: row.note, createdAt: row.created_at }))
    : null;

  return (
    <AdminConfigView
      overview={overview.data}
      fraudEnabled={fraud.data.enabled}
      priceSettings={prices.ok ? prices.data : null}
      fxCurrent={fxCurrent}
      fxHistory={fxHistory}
    />
  );
}
