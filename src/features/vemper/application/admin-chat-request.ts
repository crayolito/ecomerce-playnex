import type { Queryable } from "../../entrega";
import { CHAT_TOPIC_INVALID } from "../../../lib/errors/codes";

/**
 * Conversación admin desde la cola de fallos (U7.3): abre (o reutiliza) la
 * conversación de la orden y deja el primer mensaje del admin. Corre DENTRO de
 * la TX del orquestador admin (`runAdminMutation`): sin conversación no hay
 * marca de resolución. El comprador ve sólo el chat de su orden — token-only
 * (7.5): jamás recibe nombre o ids del proveedor.
 */
export type AdminChatRequestDTO = {
  conversationId: string;
  reused: boolean;
};

const TOPICS: readonly string[] = ["manual_request", "order_issue", "general"];

export async function createAdminChatRequest(
  db: Queryable,
  input: {
    /** Código público de la orden (`orders.public_code`), no su uuid. */
    orderId: string;
    topic: "manual_request" | "order_issue" | "general";
    note: string;
    actorUserId: string;
  },
): Promise<{ ok: true; data: AdminChatRequestDTO } | { ok: false; error: string }> {
  if (!TOPICS.includes(input.topic)) return { ok: false, error: CHAT_TOPIC_INVALID };

  const order = await db.query<{ id: string; guest_email: string | null; user_id: string | null }>(
    `SELECT id, guest_email::text AS guest_email, user_id
     FROM orders
     WHERE public_code = $1
     LIMIT 1`,
    [input.orderId],
  );
  const row = order.rows[0];
  if (!row) return { ok: false, error: CHAT_TOPIC_INVALID };

  // Una conversación abierta por orden+tema: reutilizarla (sin duplicar hilos).
  const existing = await db.query<{ id: string }>(
    `SELECT id FROM conversations
     WHERE order_id = $1::uuid AND topic = $2 AND status = 'open'
     ORDER BY created_at DESC LIMIT 1`,
    [row.id, input.topic],
  );
  let conversationId = existing.rows[0]?.id ?? null;
  let reused = conversationId !== null;
  if (!conversationId) {
    const inserted = await db.query<{ id: string }>(
      `INSERT INTO conversations
         (user_id, guest_email, order_id, order_item_id, topic, note, access_token_hash)
       VALUES ($1::uuid, $2::citext, $3::uuid, NULL, $4, $5, NULL)
       RETURNING id`,
      [row.user_id, row.guest_email, row.id, input.topic, input.note],
    );
    conversationId = inserted.rows[0]?.id ?? null;
    reused = false;
  }
  if (!conversationId) return { ok: false, error: CHAT_TOPIC_INVALID };

  await db.query(
    `INSERT INTO messages (conversation_id, sender_type, sender_user_id, kind, body)
     VALUES ($1::uuid, 'admin', $2::uuid, 'text', $3)`,
    [conversationId, input.actorUserId, input.note],
  );
  await db.query(
    `UPDATE conversations SET last_message_at = now(), updated_at = now() WHERE id = $1::uuid`,
    [conversationId],
  );
  return { ok: true, data: { conversationId, reused } };
}
