import type { Queryable } from "../../entrega/data/db";
import type { DeliveryField } from "../../entrega/domain/types";
import type { ChatDeliveryFields } from "../domain/types";
import { findOpenByManualOrder } from "../data/conversations";
import {
  findDeliveryMessageByItem,
  insertDeliveryMessage,
  insertThreadConversation,
  touchConversation,
  updateDeliveryMessage,
} from "../data/messages";

export const DELIVERY_MESSAGE_MAX = 4000;

/** Texto plano del mensaje de entrega: una línea `label: value` por campo. */
export function formatDeliveryMessage(fields: readonly DeliveryField[]): string {
  const lines = fields
    .map((field) => `${field.label}: ${field.value}`)
    .filter((line) => line.trim().length > 0);
  const text = lines.join("\n").trim();
  if (text.length <= DELIVERY_MESSAGE_MAX) return text;
  return text.slice(0, DELIVERY_MESSAGE_MAX).trimEnd();
}

function toStoredFields(fields: readonly DeliveryField[]): ChatDeliveryFields {
  return {
    kind: "fields",
    fields: fields.map((field) => ({ label: field.label, value: field.value })),
  };
}

/**
 * Publica el contenido entregado como mensaje `delivery` admin del hilo
 * `manual_request` del pedido (S5: un hilo por pedido, `order_item_id` del
 * mensaje identifica el ítem). Reutiliza el mensaje `delivery` del ítem si ya
 * existe (borrador o entrega previa) o lo crea en el hilo abierto (o uno nuevo).
 * El llamador (`deliverManual`) cierra luego con `closeOnResolve`. La fuente de
 * verdad del contenido sigue siendo `deliveries`.
 */
export async function publishManualDeliveryMessage(
  db: Queryable,
  input: {
    orderId: string;
    orderItemId: string;
    fields: readonly DeliveryField[];
    actorUserId: string;
  },
): Promise<{ conversationId: string; messageId: string } | null> {
  const body = formatDeliveryMessage(input.fields);
  if (body.length === 0) return null;

  const storedFields = toStoredFields(input.fields);
  const existingMessage = await findDeliveryMessageByItem(db, input.orderItemId);
  if (existingMessage) {
    const updated = await updateDeliveryMessage(db, {
      messageId: existingMessage.id,
      senderUserId: input.actorUserId,
      body,
      deliveryFields: storedFields,
    });
    if (!updated) return null;
    await touchConversation(db, existingMessage.conversationId);
    return {
      conversationId: existingMessage.conversationId,
      messageId: updated.id,
    };
  }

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

  const open = await findOpenByManualOrder(db, input.orderId);
  let conversationId = open?.id ?? null;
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

  const inserted = await insertDeliveryMessage(db, {
    conversationId,
    senderUserId: input.actorUserId,
    body,
    orderItemId: input.orderItemId,
    deliveryFields: storedFields,
  });
  await touchConversation(db, conversationId);
  return { conversationId, messageId: inserted.id };
}
