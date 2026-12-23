import { redirect } from "next/navigation";
import { getFraudSettings } from "@/features/admin/application/fraud-settings";
import { AdminFraudBlockedLists } from "@/features/admin/components/admin-fraud-blocked-lists";
import { AdminFraudReviewQueue } from "@/features/admin/components/admin-fraud-review-queue";
import { AdminFraudSettingsView } from "@/features/admin/components/admin-fraud-settings-view";
import { ConfigAlert } from "@/features/admin/components/admin-config-cards";
import { adminDeps } from "@/features/admin/data/admin-runtime";
import { fraudSettingsAdapter } from "@/features/admin/infra/fraud-settings-adapter";
import { fraudAdminCommands } from "@/features/antifraud/admin/commands";
import { ADMIN_PAGE_CLASS } from "@/features/admin/lib/admin-ui";
import type { ActionErrorShape } from "@/lib/errors/action-error";
import { defaultTitleForCode } from "@/lib/errors/codes";
import { getSession } from "@/lib/session/get-session";

export const dynamic = "force-dynamic";

function FraudLoadError({ error }: { error: ActionErrorShape["error"] }) {
  return (
    <main data-testid="admin-antifraude" className={ADMIN_PAGE_CLASS}>
      <h1 className="text-2xl font-semibold tracking-tight text-text sm:text-3xl">Configuración de antifraude</h1>
      <ConfigAlert tone="error">
        No se pudo cargar la configuración de antifraude ({error.code}: {defaultTitleForCode(error.code)} · ref. {error.correlationId}).
      </ConfigAlert>
    </main>
  );
}

/**
 * `/admin/configuracion/antifraude` (CFG-7). Authz en servidor (defensa en
 * profundidad sobre el layout) y errores inline sin datos del pool ni internals.
 * La superficie de edición vive en `AdminFraudSettingsView`; el motor sigue
 * siendo dueño de la validación (CHECKs espejo en el puerto).
 */
export default async function AdminAntifraudePage() {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.role !== "admin") redirect("/");

  const commands = fraudAdminCommands(adminDeps());
  const [result, listsResult, ordersResult, topupsResult] = await Promise.all([
    getFraudSettings(adminDeps(), fraudSettingsAdapter),
    commands.listBlockedLists(),
    commands.listQueuePage({}),
    commands.listTopupQueue({}),
  ]);
  if (!result.ok) return <FraudLoadError error={result.error} />;
  const initialLists = listsResult.ok ? listsResult.data : null;
  const initialLoadError = listsResult.ok ? null : listsResult.error;

  return (
    <main data-testid="admin-antifraude" className={ADMIN_PAGE_CLASS}>
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight text-text sm:text-3xl">Configuración de antifraude</h1>
        <p className="text-sm leading-relaxed text-muted">
          Administrá señales, umbrales y controles en su propia pantalla: cómo se evalúan los pedidos pagados y qué
          decide si se liberan, se demoran o quedan retenidos para revisión manual.
        </p>
      </header>
      <AdminFraudSettingsView initialSettings={result.data} />
      <AdminFraudReviewQueue
        initialOrders={ordersResult.ok ? ordersResult.data : null}
        ordersError={ordersResult.ok ? null : ordersResult.error}
        initialTopups={topupsResult.ok ? topupsResult.data : null}
        topupsError={topupsResult.ok ? null : topupsResult.error}
      />
      <AdminFraudBlockedLists
        initial={initialLists}
        initialLoadError={initialLoadError}
      />
    </main>
  );
}
