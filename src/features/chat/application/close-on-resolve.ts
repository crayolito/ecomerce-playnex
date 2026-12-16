import type { Queryable } from "../../entrega/data/db";
import { insertAudit } from "../../entrega/data/audit";
import {
  closeOpenByConversation,
  closeOpenByOrderItem,
} from "../data/conversations";

/**
 * Cierre determinístico por resolución (AC-C8). Lo invocan la entrega manual y
 * la decisión de refund (dueño Pagos/Admin ORD); nunca un TTL.
 *
 * AC-C17: el cierre queda trazado con `closed_by_type='system'` y un audit
 * `chat.conversation_closed` por conversación efectivamente cerrada (sin
 * contenido de la nota). Como el `UPDATE` filtra `status='open'`, la segunda
 * llamada no devuelve ids y no duplica el evento.
 */
export async function closeOnResolve(
  db: Queryable,
  input:
    | { orderItemId: string; correlationId?: string | null }
    | { conversationId: string; correlationId?: string | null },
): Promise<number> {
  const closedIds =
    "orderItemId" in input
      ? await closeOpenByOrderItem(db, input.orderItemId)
      : await closeOpenByConversation(db, input.conversationId);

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
