import {
  CHAT_CONVERSATION_NOT_FOUND,
  CHAT_NOT_PARTICIPANT,
} from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import type { Queryable } from "../../entrega/data/db";
import { insertAudit } from "../../entrega/data/audit";
import { hashOpaqueToken } from "../../../lib/tokens/opaque-token";
import { checkRateLimit } from "../../../lib/rate-limit/memory-rate-limit";
import {
  closeConversationAsAdmin,
  closeGuestConversation,
  closeOwnConversation,
  findConversationById,
} from "../data/conversations";
import { canAccessAs } from "../domain/access-policy";
import { ChatRateLimitedError } from "../domain/errors";
import type { ChatViewer } from "../domain/types";

export const CHAT_CLOSE_LIMIT = 30;
export const CHAT_CLOSE_WINDOW_MS = 60_000;

export type CloseRequestResult = { id: string; status: "open" | "closed" };

/**
 * `close_request` (design §6.5, AC-C17/AC-C18): idempotente, por participante o
 * admin. Actuar sobre una solicitud ajena → `CHAT_NOT_PARTICIPANT` (no filtra
 * existencia).
 *
 * Trazado del cierre: `closed_by` (uuid, FK a `users`) + `closed_by_type`. El
 * invitado y el cierre por resolución NO tienen usuario, así que `closed_by`
 * queda `NULL` y el tipo (`customer`/`system`) es lo que cuenta la historia.
 * El audit se escribe SOLO si esta llamada cerró la fila: repetir el cierre no
 * duplica el evento.
 */
export async function closeRequest(
  db: Queryable,
  input: { conversationId: string; viewer: ChatViewer; correlationId?: string | null },
): Promise<CloseRequestResult> {
  const row = await findConversationById(db, input.conversationId);
  if (!row) throw new BusinessError(CHAT_CONVERSATION_NOT_FOUND);
  if (
    !canAccessAs(input.viewer, {
      userId: row.userId,
      accessTokenHash: row.accessTokenHash,
    })
  ) {
    throw new BusinessError(CHAT_NOT_PARTICIPANT);
  }

  const actorKey =
    input.viewer.kind === "user"
      ? `chat:close:${row.id}:user:${input.viewer.userId}`
      : `chat:close:${row.id}:guest`;
  const limit = checkRateLimit({
    key: actorKey,
    limit: CHAT_CLOSE_LIMIT,
    windowMs: CHAT_CLOSE_WINDOW_MS,
  });
  if (!limit.allowed) throw new ChatRateLimitedError(limit.retryAfterSec);

  if (row.status === "closed") return { id: row.id, status: "closed" };

  const adminViewer =
    input.viewer.kind === "user" && input.viewer.role === "admin" ? input.viewer : null;
  let closed = 0;
  if (adminViewer) {
    closed = await closeConversationAsAdmin(db, { id: row.id, adminUserId: adminViewer.userId });
  } else if (input.viewer.kind === "user") {
    closed = await closeOwnConversation(db, { id: row.id, userId: input.viewer.userId });
  } else if (input.viewer.kind === "guest" && input.viewer.token) {
    closed = await closeGuestConversation(db, {
      id: row.id,
      tokenHash: hashOpaqueToken(input.viewer.token),
    });
  }

  if (closed > 0) {
    await insertAudit(db, {
      actorType: "user",
      actorUserId: input.viewer.kind === "user" ? input.viewer.userId : null,
      action: "chat.conversation_closed",
      entityType: "conversation",
      entityId: row.id,
      after: {
        via: adminViewer ? "admin" : "participant",
        closedByType: adminViewer ? "admin" : "customer",
      },
      correlationId: input.correlationId ?? null,
    });
  }

  const after = await findConversationById(db, row.id);
  return { id: row.id, status: after?.status ?? "closed" };
}
