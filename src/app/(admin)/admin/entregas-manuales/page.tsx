import { redirect } from "next/navigation";
import {
  buildLegacyEntregasRedirectUrl,
  type RawOrdersSearchParams,
} from "@/features/admin/lib/orders-search-params";
import { consoleSecuritySink } from "@/lib/log/security-event";
import { getSession } from "@/lib/session/get-session";

/**
 * Ruta vieja de la cola de entregas manuales. La lista unificada vive en
 * `/admin/pedidos`; acá se preserva authz y se redirige con los filtros útiles
 * (por defecto `delivery=manual_pending`) para no romper enlaces guardados.
 */
export default async function AdminEntregasManualesPage({
  searchParams,
}: {
  searchParams: Promise<RawOrdersSearchParams>;
}) {
  const session = await getSession();
  if (!session || session.role !== "admin") {
    consoleSecuritySink({
      event: session ? "authz_denied" : "authn_missing",
      action: "admin.delivery_queue",
      userId: session?.userId ?? null,
      ip: null,
      at: new Date().toISOString(),
    });
    redirect("/login");
  }

  redirect(buildLegacyEntregasRedirectUrl(await searchParams));
}
