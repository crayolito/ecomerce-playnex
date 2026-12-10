"use server";

import { listRefundQueue, type ListRefundQueueInput } from "../application/list-refund-queue";
import { adminDeps } from "../data/admin-runtime";

/**
 * Cola de reembolsos (AC-ORD-7). Authz, validación estricta, FIFO y `no-store`
 * viven en la aplicación; el cliente solo manda filtros y cursor.
 */
export async function listRefundQueueAction(raw: ListRefundQueueInput) {
  return listRefundQueue(adminDeps(), raw);
}
