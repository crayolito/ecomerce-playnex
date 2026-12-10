"use server";

import { importStock } from "../application/import-stock";
import { adminDeps } from "../data/admin-runtime";

/**
 * Importación de stock propio (AC-INV-1..9, AC-SEC-1..5). Authz admin, rate
 * limit y audit viven en el caso de uso; el input llega `unknown` y lo filtra
 * el allowlist estricto.
 */
export async function importStockAction(raw: unknown) {
  return importStock(adminDeps(), raw);
}
