import {
  CHAT_CLOSE_ADMIN_ONLY,
  CHAT_CLOSE_NOT_ALLOWED,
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
  closeConversationAsOrderOwner,
  closeGuestConversation,
  closeOwnConversation,
  findConversationById,
} from "../data/conversations";
import { canAccessAs } from "../domain/access-policy";
import { closePolicy } from "../domain/close-policy";
import { ChatRateLimitedError } from "../domain/errors";
import type { ChatViewer } from "../domain/types";
import { canAccessConversation, guestOrderMatches, isAdminViewer } from "./access";

export const CHAT_CLOSE_LIMIT = 30;
export const CHAT_CLOSE_WINDOW_MS = 60_000;

export type CloseRequestResult = { id: string; status: "open" | "closed" };

/**
 * `close_request` (design §6.5, AC-C17/AC-C18 + S5): idempotente, por
 * participante (sesión, token de conversación o `x-order-token` de invitado
 * dueño del pedido) o admin. Reglas por tema:
 * - general: cliente dueño o admin.
 * - order_issue: solo admin (cliente/invitado → `CHAT_CLOSE_ADMIN_ONLY`).
 * - manual_request: nadie manualmente (`CHAT_CLOSE_NOT_ALLOWED`); sólo lo
 *   cierra `closeOnResolve` cuando se completa la entrega.
 *
 * Trazado del cierre: `closed_by` + `closed_by_type`. El audit se escribe SOLO
 * si esta llamada cerró la fila: repetir el cierre no duplica el evento.
 */
export async function closeRequest(
  db: Queryable,
  input: { conversationId: string; viewer: ChatViewer; correlationId?: string | null },
): Promise<CloseRequestResult> {
  const row = await findConversationById(db, input.conversationId);
  if (!row) throw new BusinessError(CHAT_CONVERSATION_NOT_FOUND);
  if (!(await canAccessConversation(db, row, input.viewer))) {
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

  const adminViewer = isAdminViewer(input.viewer);
  const policy = closePolicy({ topic: row.topic, status: row.status, isAdmin: adminViewer });
  if (!policy.canClose) {
    if (policy.blockedReason === "admin_only") {
      throw new BusinessError(CHAT_CLOSE_ADMIN_ONLY);
    }
    throw new BusinessError(CHAT_CLOSE_NOT_ALLOWED);
  }

  let closed = 0;
  const actorUserId = input.viewer.kind === "user" ? input.viewer.userId : null;
  if (input.viewer.kind === "user" && input.viewer.role === "admin") {
    closed = await closeConversationAsAdmin(db, { id: row.id, adminUserId: input.viewer.userId });
  } else if (input.viewer.kind === "user") {
    closed = await closeOwnConversation(db, { id: row.id, userId: input.viewer.userId });
  } else if (input.viewer.kind === "guest" && input.viewer.token) {
    if (
      canAccessAs(input.viewer, {
        userId: row.userId,
        accessTokenHash: row.accessTokenHash,
      })
    ) {
      closed = await closeGuestConversation(db, {
        id: row.id,
        tokenHash: hashOpaqueToken(input.viewer.token),
      });
    } else if (
      row.orderId &&
      (await guestOrderMatches(db, input.viewer.token, row.orderId))
    ) {
      closed = await closeConversationAsOrderOwner(db, { id: row.id, orderId: row.orderId });
    }
  }

  if (closed > 0) {
    await insertAudit(db, {
      actorType: "user",
      actorUserId,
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
