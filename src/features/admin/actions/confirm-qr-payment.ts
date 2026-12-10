"use server";

import { adminDeps } from "../data/admin-runtime";
import { qrConfirmAdapter } from "../infra/qr-confirm-adapter";
import { confirmQrBobPayment } from "../application/confirm-qr-payment";

/**
 * AC-ORD-17: wrapper de la confirmación manual de QR BOB. Authz, rate limit y
 * audit son de Admin; la mutación de `payments`/`orders` es de Pagos (vía el puerto).
 */
export async function confirmQrBobPaymentAction(raw: unknown) {
  return confirmQrBobPayment(adminDeps(), qrConfirmAdapter, raw);
}
