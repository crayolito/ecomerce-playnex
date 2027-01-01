import { z } from "zod";
import { ORDER_NOT_FOUND } from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import {
  runAdminRead,
  type ActionResult,
  type AdminDeps,
} from "../data/admin-mutation";
import { readOrderDetail } from "../data/order-detail";
import { maskEmail } from "../../../lib/pii/mask-email";
import { normalizeExpectedAmount } from "../../payments/lib/payment-amount";
import type { OrderBuyerType, OrderOrigin, OrderStatus } from "./list-orders";

/**
 * Detalle del pedido (AC-ORD-2/6). Allowlist: sin `deliveries.content_enc`,
 * `stock_units.payload_enc`, créditos ni `access_token_hash`. `failure_reason`
 * es interno y solo se expone acá (nunca al cliente).
 */
export type OrderDetailDTO = {
  order: {
    id: string;
    publicCode: string;
    status: OrderStatus;
    currency: string;
    buyerType: OrderBuyerType;
    subtotal: string;
    discountTotal: string;
    total: string;
    needsAttention: boolean;
    createdAt: string;
    paidAt: string | null;
    completedAt: string | null;
    expiresAt: string | null;
    clientEmail: string;
    origin: OrderOrigin;
    createdByAdmin: { id: string; email: string | null } | null;
  };
  items: {
    id: string;
    productTitle: string;
    variantName: string;
    quantity: number;
    unitPrice: string;
    lineTotal: string;
    fulfillmentType: "own_stock" | "manual_chat" | "provider_code" | "provider_topup";
    provider: string | null;
    fulfillmentStatus: string;
    failureReason: string | null;
    isProviderFailure: boolean;
    canWalletRefund: boolean;
    refundStatus: "requested" | "approved" | "done" | "rejected" | null;
  }[];
  payments: {
    id: string;
    methodCode: string;
    status: string;
    amountExpected: string;
    currency: string;
    createdAt: string;
    confirmedAt: string | null;
  }[];
  /** Referencias (AC-ORD-6): la decisión vive en la cola, no en el detalle. */
  refundIds: string[];
  conversationId: string | null;
};

const inputSchema = z.strictObject({ orderId: z.uuid() });

async function defaultEnterRequestScope(): Promise<void> {
  const { connection } = await import("next/server");
  await connection();
}

export async function getOrder(
  deps: AdminDeps & { enterRequestScope?: () => Promise<void> },
  input: { orderId: string },
): Promise<ActionResult<OrderDetailDTO>> {
  await (deps.enterRequestScope ?? defaultEnterRequestScope)();
  return runAdminRead(deps, "orders.detail", async (db) => {
    const parsed = inputSchema.safeParse(input);
    if (!parsed.success) throw new BusinessError(ORDER_NOT_FOUND);
    const row = await readOrderDetail(db, parsed.data.orderId);
    if (!row) throw new BusinessError(ORDER_NOT_FOUND);
    const { order } = row;

    // Creador admin: solo email enmascarado si está anonimizado; nunca id crudo extra.
    const createdByAdmin: OrderDetailDTO["order"]["createdByAdmin"] =
      order.createdByAdminId !== null
        ? {
            id: order.createdByAdminId,
            email:
              order.createdByAdminEmail === null
                ? null
                : order.createdByAdminAnonymized
                  ? maskEmail(order.createdByAdminEmail)
                  : order.createdByAdminEmail,
          }
        : null;

    return {
      order: {
        id: order.id,
        publicCode: order.publicCode,
        status: order.status as OrderStatus,
        currency: order.currency,
        buyerType: order.buyerType as OrderBuyerType,
        subtotal: order.subtotal,
        discountTotal: order.discountTotal,
        total: order.total,
        needsAttention: order.needsAttention,
        createdAt: order.createdAt,
        paidAt: order.paidAt,
        completedAt: order.completedAt,
        expiresAt: order.expiresAt,
        clientEmail: order.clientAnonymized ? maskEmail(order.clientEmail ?? "") : (order.clientEmail ?? ""),
        origin: order.origin as OrderOrigin,
        createdByAdmin,
      },
      items: row.items,
      payments: row.payments.map((payment) => ({
        ...payment,
        amountExpected: normalizeExpectedAmount(payment.amountExpected),
      })),
      refundIds: row.refundIds,
      conversationId: row.conversationId,
    };
  });
}
