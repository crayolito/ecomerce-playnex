import type { Queryable } from "../../entrega/data/db";
import type { DeliveryField } from "../../entrega/domain/types";
import { findOpenByManualOrder } from "../data/conversations";
import {
  insertMessage,
  insertThreadConversation,
  touchConversation,
} from "../data/messages";

export const DELIVERY_MESSAGE_PREFIX = "Entrega manual entregada:";
export const DELIVERY_MESSAGE_MAX = 4000;

/** Texto plano del mensaje de entrega (sin `failure_reason` ni internals). */
export function formatDeliveryMessage(fields: readonly DeliveryField[]): string {
  const lines = fields
    .map((field) => `${field.label}: ${field.value}`)
    .filter((line) => line.trim().length > 0);
  const text = `${DELIVERY_MESSAGE_PREFIX}\n${lines.join("\n")}`.trim();
  if (text.length <= DELIVERY_MESSAGE_MAX) return text;
  return text.slice(0, DELIVERY_MESSAGE_MAX).trimEnd();
}

/**
 * Publica el contenido entregado como mensaje `system` del hilo
 * `manual_request` del pedido (S5: un hilo por pedido, `order_item_id NULL`).
 * Reutiliza el hilo abierto o lo crea con el dueño del pedido; el llamador
 * (`deliverManual`) cierra luego con `closeOnResolve`. La fuente de verdad del
 * contenido sigue siendo `deliveries`.
 */
export async function publishManualDeliveryMessage(
  db: Queryable,
  input: {
    orderId: string;
    orderItemId: string;
    fields: readonly DeliveryField[];
  },
): Promise<{ conversationId: string; messageId: string } | null> {
  const orderRes = await db.query<{
    user_id: string | null;
    guest_email: string | null;
  }>(
    `SELECT user_id, guest_email::text AS guest_email
     FROM orders
     WHERE id = $1
     LIMIT 1`,
    [input.orderId],
  );
  const order = orderRes.rows[0];
  if (!order) return null;

  const existing = await findOpenByManualOrder(db, input.orderId);
  let conversationId = existing?.id ?? null;
  if (!conversationId) {
    if (!order.user_id && !order.guest_email) return null;
    conversationId = await insertThreadConversation(db, {
      userId: order.user_id,
      guestEmail: order.user_id ? null : order.guest_email,
      orderId: input.orderId,
      orderItemId: null,
      topic: "manual_request",
    });
  }

  const body = formatDeliveryMessage(input.fields);
  if (body.length === 0) return null;
  const inserted = await insertMessage(db, {
    conversationId,
    senderType: "system",
    senderUserId: null,
    body,
  });
  await touchConversation(db, conversationId);
  return { conversationId, messageId: inserted.id };
}
