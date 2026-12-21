import type { Queryable } from "../../entrega/data/db";
import { insertAudit } from "../../entrega/data/audit";
import {
  closeOpenByConversation,
  closeOpenByOrderItem,
  closeOpenManualByOrder,
  countAwaitingManualByOrder,
} from "../data/conversations";

/**
 * Cierre determinístico por resolución (AC-C8 + S5/S7). Lo invocan la entrega
 * manual (incluida la entrega desde chat) y la decisión de refund; nunca un TTL.
 *
 * `manual_request` vive por pedido: se cierra sólo cuando ya no quedan ítems
 * `awaiting_manual` en ese pedido. Si quedan otros pendientes, el hilo sigue
 * abierto para entregar el resto.
 *
 * AC-C17: trazado `closed_by_type='system'` + audit `chat.conversation_closed`
 * por conversación efectivamente cerrada. El `UPDATE` filtra `status='open'`,
 * así que repetir no duplica el evento.
 */
export async function closeOnResolve(
  db: Queryable,
  input:
    | { orderItemId: string; correlationId?: string | null }
    | { orderId: string; correlationId?: string | null }
    | { conversationId: string; correlationId?: string | null },
): Promise<number> {
  let closedIds: string[];
  if ("orderId" in input) {
    const pending = await countAwaitingManualByOrder(db, input.orderId);
    closedIds = pending > 0 ? [] : await closeOpenManualByOrder(db, input.orderId);
  } else if ("orderItemId" in input) {
    closedIds = await closeOpenByOrderItem(db, input.orderItemId);
  } else {
    closedIds = await closeOpenByConversation(db, input.conversationId);
  }

  for (const conversationId of closedIds) {
    await insertAudit(db, {
      actorType: "system",
      actorUserId: null,
      action: "chat.conversation_closed",
      entityType: "conversation",
      entityId: conversationId,
      after: { via: "system", closedByType: "system" },
      correlationId: input.correlationId ?? null,
    });
  }

  return closedIds.length;
}
