import {
  CHAT_CONVERSATION_NOT_FOUND,
  CHAT_NOT_PARTICIPANT,
} from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import type { Queryable } from "../../entrega/data/db";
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
 * `close_request` (design §6.5): idempotente, por participante o admin.
 * Actuar sobre una solicitud ajena → `CHAT_NOT_PARTICIPANT` (no filtra existencia).
 */
export async function closeRequest(
  db: Queryable,
  input: { conversationId: string; viewer: ChatViewer },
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

  if (input.viewer.kind === "user" && input.viewer.role === "admin") {
    await closeConversationAsAdmin(db, {
      id: row.id,
      adminUserId: input.viewer.userId,
    });
  } else if (input.viewer.kind === "user") {
    await closeOwnConversation(db, { id: row.id, userId: input.viewer.userId });
  } else if (input.viewer.kind === "guest" && input.viewer.token) {
    await closeGuestConversation(db, {
      id: row.id,
      tokenHash: hashOpaqueToken(input.viewer.token),
    });
  }

  const after = await findConversationById(db, row.id);
  return { id: row.id, status: after?.status ?? "closed" };
}
