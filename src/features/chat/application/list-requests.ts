import {
  CHAT_CONVERSATION_NOT_FOUND,
  CHAT_NOT_PARTICIPANT,
  CHAT_ORDER_ACCESS_DENIED,
} from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import type { Queryable } from "../../entrega/data/db";
import { hashOpaqueToken } from "../../../lib/tokens/opaque-token";
import {
  findConversationById,
  findOrderForChatByTokenHash,
  listByOrderId,
  listByUser,
  listForAdmin,
  type ConversationWithRefundRow,
} from "../data/conversations";
import { canAccessAs } from "../domain/access-policy";
import type { ChatAdminRequestDTO, ChatRequestDTO, ChatViewer } from "../domain/types";
import { toChatAdminRequestDTO, toChatRequestDTO } from "./dto";

export async function getRequest(
  db: Queryable,
  input: { conversationId: string; viewer: ChatViewer },
): Promise<ChatRequestDTO> {
  const row = await findConversationById(db, input.conversationId);
  if (!row) throw new BusinessError(CHAT_CONVERSATION_NOT_FOUND);
  const allowed = canAccessAs(input.viewer, {
    userId: row.userId,
    accessTokenHash: row.accessTokenHash,
  });
  if (!allowed) throw new BusinessError(CHAT_NOT_PARTICIPANT);
  return toChatRequestDTO(row);
}

export async function listRequests(
  db: Queryable,
  input: {
    viewer: ChatViewer;
    limit?: number;
    offset?: number;
  },
): Promise<ChatRequestDTO[]> {
  const limit = Math.min(Math.max(input.limit ?? 20, 1), 50);
  const offset = Math.max(input.offset ?? 0, 0);

  if (input.viewer.kind === "user") {
    const rows = await listByUser(db, input.viewer.userId, { limit, offset });
    return rows.map(toChatRequestDTO);
  }
  if (input.viewer.kind === "guest" && input.viewer.token) {
    const order = await findOrderForChatByTokenHash(
      db,
      hashOpaqueToken(input.viewer.token),
    );
    if (!order) throw new BusinessError(CHAT_ORDER_ACCESS_DENIED);
    const rows = await listByOrderId(db, order.id, { limit, offset });
    return rows.map(toChatRequestDTO);
  }
  throw new BusinessError(CHAT_ORDER_ACCESS_DENIED);
}

/** Bandeja admin paginada (sin contenido entregado ni tokens). */
export async function listAdminRequests(
  db: Queryable,
  input: { viewer: ChatViewer; limit?: number; offset?: number },
): Promise<ChatAdminRequestDTO[]> {
  if (input.viewer.kind !== "user" || input.viewer.role !== "admin") {
    throw new BusinessError(CHAT_NOT_PARTICIPANT);
  }
  const limit = Math.min(Math.max(input.limit ?? 20, 1), 50);
  const offset = Math.max(input.offset ?? 0, 0);
  const rows: ConversationWithRefundRow[] = await listForAdmin(db, { limit, offset });
  return rows.map(toChatAdminRequestDTO);
}
