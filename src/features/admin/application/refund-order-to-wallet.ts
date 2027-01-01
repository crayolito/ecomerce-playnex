import { z } from "zod";
import {
  ORDER_NOT_FOUND,
  REFUND_ACTION_NOT_ALLOWED,
  REFUND_ALREADY_DONE,
  REFUND_ITEM_ALREADY_ACTIVE,
  REFUND_ITEM_NOT_IN_ORDER,
} from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import type { ItemStatus, OrderStatus } from "../../entrega/domain/types";
import { addDecimals } from "../../payments/lib/refund-state";
import { completeItemRefundToWallet } from "../../payments/lib/refunds";
import { runAdminMutation, type ActionResult, type AdminDeps } from "../data/admin-mutation";
import {
  canRefundOrderToWallet,
  isItemEligibleForWalletRefund,
} from "../lib/order-refund-eligibility";

/** `admin:refund-order:*` 60/h por actor, misma familia que refund-decision. */
export const REFUND_ORDER_LIMIT = 60;
export const REFUND_ORDER_WINDOW_MS = 60 * 60 * 1000;

const inputSchema = z.strictObject({
  orderId: z.uuid(),
  orderItemId: z.uuid().optional(),
});

export type RefundOrderToWalletItemDTO = {
  orderItemId: string;
  productTitle: string;
  refundId: string;
  amountBob: string;
  amountUsd: string;
};

export type RefundOrderToWalletDTO = {
  orderId: string;
  refunds: RefundOrderToWalletItemDTO[];
  totalAmountBob: string;
  totalAmountUsd: string;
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
  order_item_id: string;
  status: "requested" | "approved" | "done";
};

/**
 * Reembolso directo a billetera desde el detalle del pedido (cliente registrado):
 * - con `orderItemId`: reembolsa ese único ítem;
 * - sin `orderItemId`: reembolsa todos los ítems no reembolsados del pedido.
 *
 * Orden fijo de locks `orders → order_items → refunds` (mismo criterio que Pagos).
 * El monto sale del prorrateo existente de `completeItemRefundToWallet`; nunca
 * se acepta monto del cliente. Invitado, pedido no pagado o ítem no elegible
 * (ni entregado ni fallo de proveedor) ⇒ `REFUND_ACTION_NOT_ALLOWED`. Un ítem
 * con reembolso activo se resuelve en la cola `/admin/pedidos/reembolsos`.
 */
export function refundOrderToWallet(
  deps: AdminDeps,
  raw: unknown,
): Promise<ActionResult<RefundOrderToWalletDTO>> {
  return runAdminMutation(deps, raw, {
    action: "order.refund_to_wallet",
    entityType: "order",
    invalidate: null,
    schema: inputSchema,
    rateLimit: {
      key: (session) => `admin:refund-order:${session.userId}`,
      limit: REFUND_ORDER_LIMIT,
      windowMs: REFUND_ORDER_WINDOW_MS,
    },
    mutate: async (client, input, actor) => {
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
        [input.orderId],
      );
      const order = orderRes.rows[0];
      if (!order) throw new BusinessError(ORDER_NOT_FOUND);

      const paymentRes = await client.query<{ ok: number }>(
        `SELECT 1 AS ok FROM payments
         WHERE order_id = $1::uuid AND status = 'confirmed'
         LIMIT 1`,
        [order.id],
      );
      if (
        !canRefundOrderToWallet({
          buyerType: order.user_id === null ? "guest" : "registered",
          orderStatus: order.status,
          hasConfirmedPayment: paymentRes.rows.length > 0,
        })
      ) {
        throw new BusinessError(REFUND_ACTION_NOT_ALLOWED);
      }
      const userId = order.user_id;
      if (!userId) throw new BusinessError(REFUND_ACTION_NOT_ALLOWED);

      // Lock #2: order_items.
      const itemRes = input.orderItemId
        ? await client.query<LockedItem>(
            `SELECT id::text AS id,
                    product_title,
                    fulfillment_status,
                    fulfillment_type
             FROM order_items
             WHERE id = $1::uuid AND order_id = $2::uuid
             FOR UPDATE`,
            [input.orderItemId, order.id],
          )
        : await client.query<LockedItem>(
            `SELECT id::text AS id,
                    product_title,
                    fulfillment_status,
                    fulfillment_type
             FROM order_items
             WHERE order_id = $1::uuid
             ORDER BY created_at ASC, id ASC
             FOR UPDATE`,
            [order.id],
          );
      const items = itemRes.rows;
      if (input.orderItemId && items.length === 0) {
        throw new BusinessError(REFUND_ITEM_NOT_IN_ORDER);
      }
      if (items.length === 0) throw new BusinessError(REFUND_ACTION_NOT_ALLOWED);

      // Lock #3: refunds activos o done de los ítems objetivo.
      const refundsRes = await client.query<LockedRefund>(
        `SELECT id::text AS id,
                order_item_id::text AS order_item_id,
                status
         FROM refunds
         WHERE order_item_id = ANY($1::uuid[])
           AND status IN ('requested', 'approved', 'done')
         ORDER BY created_at ASC, id ASC
         FOR UPDATE`,
        [items.map((item) => item.id)],
      );
      const doneItems = new Set<string>();
      const activeItems = new Set<string>();
      for (const refund of refundsRes.rows) {
        if (refund.status === "done") doneItems.add(refund.order_item_id);
        else activeItems.add(refund.order_item_id);
      }

      let targets: LockedItem[];
      if (input.orderItemId) {
        const item = items[0];
        if (doneItems.has(item.id)) throw new BusinessError(REFUND_ALREADY_DONE);
        if (activeItems.has(item.id)) throw new BusinessError(REFUND_ITEM_ALREADY_ACTIVE);
        if (
          !isItemEligibleForWalletRefund({
            fulfillmentStatus: item.fulfillment_status,
            fulfillmentType: item.fulfillment_type,
          })
        ) {
          throw new BusinessError(REFUND_ACTION_NOT_ALLOWED);
        }
        targets = [item];
      } else {
        const pendingItems = items.filter((item) => !doneItems.has(item.id));
        if (pendingItems.length === 0) throw new BusinessError(REFUND_ALREADY_DONE);
        for (const item of pendingItems) {
          if (activeItems.has(item.id)) throw new BusinessError(REFUND_ITEM_ALREADY_ACTIVE);
          if (
            !isItemEligibleForWalletRefund({
              fulfillmentStatus: item.fulfillment_status,
              fulfillmentType: item.fulfillment_type,
            })
          ) {
            throw new BusinessError(REFUND_ACTION_NOT_ALLOWED);
          }
        }
        targets = pendingItems;
      }

      const refunds: RefundOrderToWalletItemDTO[] = [];
      let totalAmountBob = "0.00";
      let totalAmountUsd = "0.00";
      for (const item of targets) {
        const settlement = await completeItemRefundToWallet(client, {
          order: {
            id: order.id,
            user_id: userId,
            currency: order.currency,
            fx_rate_to_bob: order.fx_rate_to_bob,
            public_code: order.public_code,
            user_email: order.user_email,
            guest_email: order.guest_email,
          },
          orderItemId: item.id,
          existingRefund: null,
          actorUserId: actor.userId,
        });
        refunds.push({
          orderItemId: item.id,
          productTitle: item.product_title,
          refundId: settlement.refundId,
          amountBob: settlement.amountBob,
          amountUsd: settlement.amountUsd,
        });
        totalAmountBob = addDecimals(totalAmountBob, settlement.amountBob);
        totalAmountUsd = addDecimals(totalAmountUsd, settlement.amountUsd);
      }

      return {
        entityId: order.id,
        before: { status: order.status, itemIds: targets.map((item) => item.id) },
        after: {
          status: order.status,
          refunds: refunds.map((refund) => ({
            orderItemId: refund.orderItemId,
            refundId: refund.refundId,
            amountBob: refund.amountBob,
            amountUsd: refund.amountUsd,
          })),
          totalAmountBob,
          totalAmountUsd,
        },
        data: {
          orderId: order.id,
          refunds,
          totalAmountBob,
          totalAmountUsd,
        },
      };
    },
  });
}
