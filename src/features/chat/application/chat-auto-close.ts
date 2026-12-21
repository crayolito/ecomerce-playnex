import type { Queryable } from "../../entrega/data/db";
import { insertAudit } from "../../entrega/data/audit";
import { closeStaleGeneralConversations } from "../data/conversations";

/** Lote máximo por corrida del tick `chat-auto-close-tick`. */
export const CHAT_AUTO_CLOSE_BATCH_LIMIT = 200;

export type ChatAutoCloseTickResult = {
  closed: number;
};

/**
 * Auto-cierre 24 h de conversaciones `general` (S5). Corre en la conexión
 * dedicada del tick (con advisory lock tomado por el handler) y dentro de una
 * transacción: UPDATE acotado con `FOR UPDATE SKIP LOCKED` + un audit
 * `chat.conversation_closed` por conversación cerrada.
 *
 * Predicado exacto:
 * `topic='general' AND status='open' AND COALESCE(last_message_at, created_at)
 *  < now() - interval '24 hours'`.
 */
export async function runChatAutoCloseTick(input: {
  db: Queryable;
  correlationId: string;
}): Promise<ChatAutoCloseTickResult> {
  await input.db.query("BEGIN");
  try {
    const rows = await closeStaleGeneralConversations(input.db, {
      limit: CHAT_AUTO_CLOSE_BATCH_LIMIT,
    });
    for (const row of rows) {
      await insertAudit(input.db, {
        actorType: "system",
        actorUserId: null,
        action: "chat.conversation_closed",
        entityType: "conversation",
        entityId: row.id,
        after: {
          via: "system",
          closedByType: "system",
          reason: "auto_close_24h",
        },
        correlationId: input.correlationId,
      });
    }
    await input.db.query("COMMIT");
    return { closed: rows.length };
  } catch (error) {
    try {
      await input.db.query("ROLLBACK");
    } catch {
      /* el error original manda */
    }
    throw error;
  }
}
