"use server";

import { listPendingQrPayments } from "../application/list-pending-qr-payments";
import { adminDeps } from "../data/admin-runtime";

/**
 * AC-ORD-17: refresco de la pestaña "Pagos por confirmar" tras confirmar un QR.
 * Authz real (`runAdminRead`), validación y `no-store` viven en la capa de aplicación;
 * el cliente solo puede enviar `cursor` (allowlist design §8).
 */
export async function listPendingQrPaymentsAction(raw: { cursor?: string }) {
  return listPendingQrPayments(adminDeps(), raw);
}
