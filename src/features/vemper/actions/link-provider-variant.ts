"use server";

import { adminDeps } from "../../admin/data/admin-runtime";
import { linkProviderVariant } from "../application/link-provider-variant";

/**
 * Acción admin de `/admin/proveedores`: vincula una variante a un plan del
 * proveedor o la desvincula (E-2). Authz → rate limit → allowlist → TX
 * { update + audit } lo hace `runAdminMutation`.
 */
export async function linkProviderVariantAction(raw: unknown) {
  return linkProviderVariant(adminDeps(), raw);
}
