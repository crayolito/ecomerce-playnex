import { DELIVERY_RETRY_NOT_ALLOWED } from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import { insertAudit } from "../data/audit";
import type { Queryable } from "../data/db";
import { insertReleaseJob } from "../data/jobs";
import { lockItemById, resetItemForRetry } from "../data/order-items";
import { RETRYABLE_FAILURE_REASONS, isRetryableFailureReason } from "../domain/retry-policy";

export type RetryResult = {
  orderId: string;
  itemId: string;
  previousFailureReason: string;
  enqueued: boolean;
};

/**
 * TX-RetryItem (design §6.7, AC-E16). Corre dentro de una TX ya abierta.
 * Reintento concurrente: el segundo ve el ítem ya `pending` → 409, y si el
 * INSERT del job choca con uno `pending|processing` también revierte (409).
 */
export async function retryFailedItem(
  db: Queryable,
  input: {
    itemId: string;
    actorUserId: string;
    ip: string | null;
    now?: Date;
    correlationId?: string | null;
  },
): Promise<RetryResult> {
  const item = await lockItemById(db, input.itemId);
  if (!item) throw new BusinessError(DELIVERY_RETRY_NOT_ALLOWED);
  if (item.fulfillmentStatus !== "failed") {
    throw new BusinessError(DELIVERY_RETRY_NOT_ALLOWED);
  }
  if (!isRetryableFailureReason(item.failureReason)) {
    throw new BusinessError(DELIVERY_RETRY_NOT_ALLOWED);
  }

  const reset = await resetItemForRetry(db, item.id, [...RETRYABLE_FAILURE_REASONS]);
  if (!reset) throw new BusinessError(DELIVERY_RETRY_NOT_ALLOWED);

  const now = input.now ?? new Date();
  const enqueued = await insertReleaseJob(db, { orderId: item.orderId, now });
  if (!enqueued) throw new BusinessError(DELIVERY_RETRY_NOT_ALLOWED);

  await insertAudit(db, {
    actorType: "user",
    actorUserId: input.actorUserId,
    action: "delivery.retry",
    entityType: "order_item",
    entityId: item.id,
    after: { failureReason: item.failureReason },
    ip: input.ip,
    correlationId: input.correlationId ?? null,
  });

  return {
    orderId: item.orderId,
    itemId: item.id,
    previousFailureReason: item.failureReason ?? "",
    enqueued,
  };
}
