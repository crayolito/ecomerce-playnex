"use server";

import { refundFailedItemToWallet } from "../application/refund-failed-item";
import { adminDeps } from "../data/admin-runtime";

/**
 * S9: "Reembolsar a billetera" un ítem con falla de proveedor (cliente
 * registrado). Authz, rate limit, validación, TX y audit viven en la
 * aplicación; el input es `unknown` y el allowlist estricto lo aplica Zod.
 */
export async function refundFailedItemToWalletAction(raw: unknown) {
  return refundFailedItemToWallet(adminDeps(), raw);
}
