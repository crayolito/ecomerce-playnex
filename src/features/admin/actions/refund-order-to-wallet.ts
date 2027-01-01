"use server";

import { refundOrderToWallet } from "../application/refund-order-to-wallet";
import { adminDeps } from "../data/admin-runtime";

/**
 * «Reembolsar producto» / «Reembolsar pedido total» a la billetera de un cliente
 * registrado desde el detalle del pedido. Authz, rate limit, validación, TX,
 * prorrateo y audit viven en la aplicación; el input es `unknown` y el allowlist
 * estricto lo aplica Zod.
 */
export async function refundOrderToWalletAction(raw: unknown) {
  return refundOrderToWallet(adminDeps(), raw);
}
