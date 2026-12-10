"use server";

import { adminDeps } from "../../admin/data/admin-runtime";
import { updateProviderAccount } from "../application/admin-providers";

/**
 * Acción admin de `/admin/proveedores`: habilita/deshabilita un proveedor y su
 * umbral de saldo. Authz → rate limit → validación → TX { update + audit } lo
 * hace `runAdminMutation`; acá sólo se pasan las dependencias reales.
 */
export async function updateProviderSettingsAction(raw: unknown) {
  return updateProviderAccount(adminDeps(), raw);
}
