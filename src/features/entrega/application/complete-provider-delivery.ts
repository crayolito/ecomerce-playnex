import type { Queryable } from "../data/db";
import {
  findDeliveredDelivery,
  insertDeliveredDelivery,
  isUniqueViolation,
} from "../data/deliveries";
import { listItemStatusesByOrder, lockItemById, markItemDelivered } from "../data/order-items";
import { applyOrderState, lockOrderForUpdate } from "../data/orders";
import {
  lockProviderOrderById,
  markProviderOrderCompleted,
} from "../data/provider-orders";
import { buildProviderEnvelope } from "../domain/content-envelope";
import { nextOrderState } from "../domain/order-state";
import { sealContent } from "../infra/keyring";
import { maybeEnqueueAutomaticReady } from "./maybe-enqueue-order-email";

export type CompleteProviderInput = {
  providerOrderId: string;
  content: unknown;
  externalOrderId: string | null;
  costTotalUsd: string | null;
};

export type CompleteProviderOutcome =
  | { kind: "delivered"; deliveryId: string }
  | { kind: "noop"; deliveryId: string | null };

/**
 * TX-ProviderResult (design §6.4): idempotente. El proveedor la invoca al `completed`.
 * La llamada externa ya ocurrió fuera de esta TX.
 */
export async function completeProviderDelivery(
  db: Queryable,
  input: CompleteProviderInput,
): Promise<CompleteProviderOutcome> {
  const head = await db.query<{ order_item_id: string; order_id: string }>(
    `SELECT po.order_item_id, oi.order_id
     FROM provider_orders po
     JOIN order_items oi ON oi.id = po.order_item_id
     WHERE po.id = $1`,
    [input.providerOrderId],
  );
  const headRow = head.rows[0];
  if (!headRow) throw new Error("provider_order inexistente");

  // Mismo orden de locks que TX-Release: pedido → ítem (evita deadlocks).
  const order = await lockOrderForUpdate(db, headRow.order_id);
  if (!order) throw new Error("order inexistente");

  const providerOrder = await lockProviderOrderById(db, input.providerOrderId);
  if (!providerOrder) throw new Error("provider_order inexistente");

  const existing = await findDeliveredDelivery(db, providerOrder.orderItemId);
  if (existing) {
    await markProviderOrderCompleted(db, providerOrder.id, {
      externalOrderId: input.externalOrderId,
      costTotalUsd: input.costTotalUsd,
    });
    return { kind: "noop", deliveryId: existing.id };
  }

  const item = await lockItemById(db, providerOrder.orderItemId);
  if (!item) throw new Error("order_item inexistente");

  if (item.fulfillmentStatus === "cancelled") {
    throw new Error("order_item cancelado: no se entrega");
  }

  const envelope = buildProviderEnvelope(input.content);
  const contentEnc = sealContent(envelope);

  let deliveryId: string;
  try {
    deliveryId = await insertDeliveredDelivery(db, {
      orderItemId: item.id,
      source: "provider",
      contentEnc,
      deliveredBy: null,
    });
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    const again = await findDeliveredDelivery(db, item.id);
    return { kind: "noop", deliveryId: again?.id ?? null };
  }

  await markItemDelivered(db, item.id, ["processing", "pending", "reserved"]);
  await markProviderOrderCompleted(db, providerOrder.id, {
    externalOrderId: input.externalOrderId,
    costTotalUsd: input.costTotalUsd,
  });

  const statuses = await listItemStatusesByOrder(db, item.orderId);
  const next = nextOrderState(
    order.status,
    statuses.map((row) => ({ status: row.status })),
  );
  if (next.kind === "transition") {
    await applyOrderState(db, item.orderId, next);
  }

  // Misma TX del webhook (AC-EM-17): el correo sale cuando el último
  // automático queda delivered; `failed`/`pending` no disparan.
  await maybeEnqueueAutomaticReady(db, item.orderId);

  return { kind: "delivered", deliveryId };
}
