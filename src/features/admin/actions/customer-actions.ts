"use server";

import { listCustomers, type CustomerListInput } from "../application/list-customers";
import { adminDeps } from "../data/admin-runtime";

/**
 * Listado real de `/admin/clientes` (AC-CLI-1/2/8). Authz, validación, keyset y
 * `no-store` viven en la capa de aplicación; el cliente solo manda filtros.
 */
export async function listCustomersAction(raw: CustomerListInput) {
  return listCustomers(adminDeps(), raw);
}
