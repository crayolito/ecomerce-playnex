"use server";

import { adminDeps } from "../data/admin-runtime";
import {
  listLatePayments,
  resolveLatePayment,
} from "../application/late-payments";

/**
 * Cola "Pagos tardíos": lectura admin paginada (keyset FIFO) y resolución
 * auditada. Authz/rate limit/validación viven en la capa de aplicación.
 */
export async function listLatePaymentsAction(raw: unknown) {
  return listLatePayments(adminDeps(), raw as { cursor?: string; limit?: number });
}

export async function resolveLatePaymentAction(raw: unknown) {
  return resolveLatePayment(adminDeps(), raw);
}
