"use server";

import { adminDeps } from "../../admin/data/admin-runtime";
import { forceProviderSync } from "../application/force-provider-sync";

/**
 * "Sincronizar ahora" (AC-SYNC-3): admin-only, cooldown de 5 min por proveedor,
 * 10/h por admin y lock por proveedor (dos clics concurrentes ⇒ un request).
 */
export async function forceProviderSyncAction(raw: unknown) {
  return forceProviderSync(adminDeps(), raw);
}
