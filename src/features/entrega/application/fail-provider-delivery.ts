import type { Queryable } from "../data/db";
import { listItemStatusesByOrder, lockItemById, setItemFailed } from "../data/order-items";
import { applyOrderState, lockOrderForUpdate } from "../data/orders";
import { lockProviderOrderById, markProviderOrderAttention } from "../data/provider-orders";
import { nextOrderState } from "../domain/order-state";

export type FailProviderDeliveryInput = {
  providerOrderId: string;
  /** Motivo estable del fallo (se persiste en ítem e intent). */
  reason: string;
  externalOrderId?: string | null;
  /** `failed` terminal o `requires_action` (decisión humana/espera del jugador). */
  status?: "failed" | "requires_action";
};

export type FailProviderDeliveryOutcome = {
  kind: "failed" | "requires_action" | "noop";
  orderItemId: string;
  orderId: string;
};

/**
 * TX-ProviderFailure: marca el ítem fallido y el pedido con atención sin
 * tocar la billetera del comprador (S4: el saldo devuelto es del proveedor).
 * Mismo orden de locks que TX-Release/TX-ProviderResult: pedido → intent → ítem.
 */
export async function failProviderDelivery(
  db: Queryable,
  input: FailProviderDeliveryInput,
): Promise<FailProviderDeliveryOutcome> {
  const status = input.status ?? "failed";
  const head = await db.query<{ order_item_id: string; order_id: string }>(
    `SELECT po.order_item_id, oi.order_id
     FROM provider_orders po
     JOIN order_items oi ON oi.id = po.order_item_id
     WHERE po.id = $1`,
    [input.providerOrderId],
  );
  const headRow = head.rows[0];
  if (!headRow) throw new Error("provider_order inexistente");

  const order = await lockOrderForUpdate(db, headRow.order_id);
  if (!order) throw new Error("order inexistente");
  const providerOrder = await lockProviderOrderById(db, input.providerOrderId);
  if (!providerOrder) throw new Error("provider_order inexistente");
  const item = await lockItemById(db, providerOrder.orderItemId);
  if (!item) throw new Error("order_item inexistente");

  if (item.fulfillmentStatus === "delivered" || item.fulfillmentStatus === "cancelled") {
    await markProviderOrderAttention(db, providerOrder.id, {
      status,
      lastError: input.reason,
      externalOrderId: input.externalOrderId ?? null,
    });
    return { kind: "noop", orderItemId: item.id, orderId: item.orderId };
  }

  await setItemFailed(db, item.id, input.reason);
  await markProviderOrderAttention(db, providerOrder.id, {
    status,
    lastError: input.reason,
    externalOrderId: input.externalOrderId ?? null,
  });

  const statuses = await listItemStatusesByOrder(db, item.orderId);
  const next = nextOrderState(
    order.status,
    statuses.map((row) => ({ status: row.status })),
  );
  if (next.kind === "transition") {
    await applyOrderState(db, item.orderId, next);
  } else if (order.status === "paid" || order.status === "fulfilling") {
    await applyOrderState(db, item.orderId, {
      status: "fulfilling",
      setCompletedAt: false,
      raiseAttention: true,
    });
  }

  return { kind: status, orderItemId: item.id, orderId: item.orderId };
}
