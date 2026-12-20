"use server";

import { listCustomers, type CustomerListInput } from "../application/list-customers";
import { adjustCustomerWallet } from "../application/adjust-customer-wallet";
import { setCustomerReseller } from "../application/set-customer-reseller";
import { setCustomerStatus } from "../application/set-customer-status";
import { adminDeps } from "../data/admin-runtime";

/**
 * Listado real de `/admin/clientes` (AC-CLI-1/2/8). Authz, validación, keyset y
 * `no-store` viven en la capa de aplicación; el cliente solo manda filtros.
 */
export async function listCustomersAction(raw: CustomerListInput) {
  return listCustomers(adminDeps(), raw);
}

/** AC-CLI-3/4: suspender/reactivar; el servidor revalida guardas y revoca sesiones. */
export async function setCustomerStatusAction(raw: unknown) {
  return setCustomerStatus(adminDeps(), raw);
}

/** AC-CLI-5/6: autorizar/revocar revendedor; revalida estado y cierra sesiones. */
export async function setCustomerResellerAction(raw: unknown) {
  return setCustomerReseller(adminDeps(), raw);
}

/** S2: ajuste manual de saldo BOB con ledger inmutable, auditoría e idempotencia. */
export async function adjustCustomerWalletAction(raw: unknown) {
  return adjustCustomerWallet(adminDeps(), raw);
}
