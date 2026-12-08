import type { Queryable } from "../../entrega/data/db";
import {
  closeOpenByConversation,
  closeOpenByOrderItem,
} from "../data/conversations";

/**
 * Cierre determinístico por resolución (AC-C8). Lo invocan la entrega manual
 * y la decisión de refund (dueño Pagos/Admin ORD); nunca un TTL.
 */
export async function closeOnResolve(
  db: Queryable,
  input: { orderItemId: string } | { conversationId: string },
): Promise<number> {
  if ("orderItemId" in input) return closeOpenByOrderItem(db, input.orderItemId);
  return closeOpenByConversation(db, input.conversationId);
}
