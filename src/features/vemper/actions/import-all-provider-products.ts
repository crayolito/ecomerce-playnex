"use server";

import { adminDeps } from "../../admin/data/admin-runtime";
import { importAllProviderProducts } from "../application/import-all-provider-products";

/**
 * «Traer todos los productos» de un proveedor: importa el espejo válido no
 * vinculado sin selección ni categoría local, sin pisar ediciones del admin.
 * Authz/rate limit/auditoría los aplica `runAdminMutation` vía el caso de uso.
 */
export async function importAllProviderProductsAction(raw: unknown) {
  return importAllProviderProducts(adminDeps(), raw);
}
