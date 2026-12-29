import { z } from "zod";
import {
  ORDER_NOT_FOUND,
  REFUND_ACTION_NOT_ALLOWED,
  REFUND_ALREADY_DONE,
  REFUND_ITEM_NOT_IN_ORDER,
} from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import { closeOnResolve } from "../../chat/application/close-on-resolve";
import { applyOrderState } from "../../entrega/data/orders";
import { nextOrderState } from "../../entrega/domain/order-state";
import type { ItemStatus, OrderStatus } from "../../entrega/domain/types";
import { completeItemRefundToWallet } from "../../payments/lib/refunds";
import {
  runAdminMutation,
  type ActionResult,
  type AdminDeps,
} from "../data/admin-mutation";

/** `admin:refund-failed-item:*` 60/h por actor, misma familia que refund-decision. */
export const REFUND_FAILED_ITEM_LIMIT = 60;
export const REFUND_FAILED_ITEM_WINDOW_MS = 60 * 60 * 1000;

const inputSchema = z.strictObject({ orderItemId: z.uuid() });

export type RefundFailedItemDTO = {
  orderItemId: string;
  refundId: string;
  amountBob: string;
  amountUsd: string;
  orderStatus: OrderStatus;
};

type LockedOrder = {
  id: string;
  user_id: string | null;
  status: OrderStatus;
  currency: "BOB" | "USD";
  fx_rate_to_bob: string;
  public_code: string;
  guest_email: string | null;
  user_email: string | null;
};

type LockedItem = {
  id: string;
  product_title: string;
  fulfillment_status: ItemStatus;
  fulfillment_type: string;
};

type LockedRefund = {
  id: string;
  payment_id: string;
  amount_bob: string;
  status: "requested" | "approved" | "done";
};

const PROVIDER_FAILURE_TYPES: ReadonlySet<string> = new Set([
  "provider_code",
  "provider_topup",
]);

function isProviderFailureType(type: string): boolean {
  return PROVIDER_FAILURE_TYPES.has(type);
}

/**
 * S9: el admin reembolsa a la billetera un ítem con falla de proveedor.
 *
 * Orden fijo de locks `orders → order_items → refunds` (mismo criterio que
 * Pagos) para que dos llamadas concurrentes no dupliquen crédito:
 * - ítem `failed` de `provider_code|provider_topup` en pedido vivo de un
 *   cliente registrado (invitado ⇒ `REFUND_ACTION_NOT_ALLOWED`, sin escrituras);
 * - reutiliza una fila `requested|approved` del ítem o crea una `done` con el
 *   prorrateo existente de Pagos; acredita `wallet_ledger` una sola vez;
 * - ítem pasa a `cancelled`, se reaplica `nextOrderState` (todos terminales ⇒
 *   pedido `completed`) y se cierra el hilo `manual_request` si ya no quedan
 *   ítems `awaiting_manual`. Nunca abre un chat.
 */
export function refundFailedItemToWallet(
  deps: AdminDeps,
  raw: unknown,
): Promise<ActionResult<RefundFailedItemDTO>> {
  return runAdminMutation(deps, raw, {
    action: "entrega.refund_failed_item",
    entityType: "order_item",
    invalidate: null,
    schema: inputSchema,
    rateLimit: {
      key: (session) => `admin:refund-failed-item:${session.userId}`,
      limit: REFUND_FAILED_ITEM_LIMIT,
      windowMs: REFUND_FAILED_ITEM_WINDOW_MS,
    },
    mutate: async (client, input, actor) => {
      const pre = await client.query<{ order_id: string }>(
        `SELECT order_id::text AS order_id FROM order_items WHERE id = $1::uuid`,
        [input.orderItemId],
      );
      const orderId = pre.rows[0]?.order_id;
      if (!orderId) throw new BusinessError(REFUND_ITEM_NOT_IN_ORDER);

      // Lock #1: orders.
      const orderRes = await client.query<LockedOrder>(
        `SELECT o.id::text AS id,
                o.user_id::text AS user_id,
                o.status,
                o.currency,
                o.fx_rate_to_bob::text AS fx_rate_to_bob,
                o.public_code,
                o.guest_email::text AS guest_email,
                u.email::text AS user_email
         FROM orders o
         LEFT JOIN users u ON u.id = o.user_id
         WHERE o.id = $1::uuid
         FOR UPDATE OF o`,
        [orderId],
      );
      const order = orderRes.rows[0];
      if (!order) throw new BusinessError(ORDER_NOT_FOUND);

      // Lock #2: order_items.
      const itemRes = await client.query<LockedItem>(
        `SELECT id::text AS id,
                product_title,
                fulfillment_status,
                fulfillment_type
         FROM order_items
         WHERE id = $1::uuid AND order_id = $2::uuid
         FOR UPDATE`,
        [input.orderItemId, order.id],
      );
      const item = itemRes.rows[0];
      if (!item) throw new BusinessError(REFUND_ITEM_NOT_IN_ORDER);

      // Lock #3: refunds activos/done del ítem.
      const refundsRes = await client.query<LockedRefund>(
        `SELECT id::text AS id,
                payment_id::text AS payment_id,
                amount_bob::text AS amount_bob,
                status
         FROM refunds
         WHERE order_item_id = $1::uuid
           AND status IN ('requested', 'approved', 'done')
         ORDER BY created_at ASC, id ASC
         FOR UPDATE`,
        [item.id],
      );
      if (refundsRes.rows.some((row) => row.status === "done")) {
        throw new BusinessError(REFUND_ALREADY_DONE);
      }

      if (order.user_id === null) {
        throw new BusinessError(REFUND_ACTION_NOT_ALLOWED);
      }
      if (order.status !== "paid" && order.status !== "fulfilling") {
        throw new BusinessError(REFUND_ACTION_NOT_ALLOWED);
      }
      if (item.fulfillment_status !== "failed") {
        throw new BusinessError(REFUND_ACTION_NOT_ALLOWED);
      }
      if (!isProviderFailureType(item.fulfillment_type)) {
        throw new BusinessError(REFUND_ACTION_NOT_ALLOWED);
      }

      const activeRefund =
        refundsRes.rows.find(
          (row): row is LockedRefund & { status: "requested" | "approved" } =>
            row.status === "requested" || row.status === "approved",
        ) ?? null;

      const settlement = await completeItemRefundToWallet(client, {
        order: {
          id: order.id,
          user_id: order.user_id,
          currency: order.currency,
          fx_rate_to_bob: order.fx_rate_to_bob,
          public_code: order.public_code,
          user_email: order.user_email,
          guest_email: order.guest_email,
        },
        orderItemId: item.id,
        existingRefund: activeRefund,
        actorUserId: actor.userId,
      });

      await client.query(
        `UPDATE order_items
         SET fulfillment_status = 'cancelled', updated_at = now()
         WHERE id = $1::uuid`,
        [item.id],
      );

      const statuses = await client.query<{ status: ItemStatus }>(
        `SELECT fulfillment_status AS status
         FROM order_items
         WHERE order_id = $1::uuid`,
        [order.id],
      );
      const next = nextOrderState(order.status, statuses.rows);
      let orderStatus: OrderStatus = order.status;
      if (next.kind === "transition") {
        await applyOrderState(client, order.id, {
          status: next.status,
          setCompletedAt: next.setCompletedAt,
          raiseAttention: next.raiseAttention,
        });
        orderStatus = next.status;
      }

      // Sin auto-apertura de chat: sólo cierra el hilo manual_request abierto
      // cuando ya no quedan ítems awaiting_manual en el pedido.
      await closeOnResolve(client, {
        orderId: order.id,
        correlationId: actor.correlationId ?? null,
      });

      return {
        entityId: item.id,
        before: {
          fulfillmentStatus: item.fulfillment_status,
          refundId: activeRefund?.id ?? null,
          refundStatus: activeRefund?.status ?? null,
        },
        after: {
          fulfillmentStatus: "cancelled",
          orderStatus,
          refundId: settlement.refundId,
          destination: "wallet",
          amountBob: settlement.amountBob,
          amountUsd: settlement.amountUsd,
        },
        data: {
          orderItemId: item.id,
          refundId: settlement.refundId,
          amountBob: settlement.amountBob,
          amountUsd: settlement.amountUsd,
          orderStatus,
        },
      };
    },
  });
}
