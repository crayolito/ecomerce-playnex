import {
  CHAT_CONVERSATION_NOT_FOUND,
  CHAT_ORDER_ACCESS_DENIED,
  CHAT_NOT_PARTICIPANT,
} from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import { hashOpaqueToken } from "../../../lib/tokens/opaque-token";
import type { Queryable } from "../../entrega/data/db";
import {
  findConversationById,
  findOrderForChatByTokenHash,
  type ConversationWithRefundRow,
} from "../data/conversations";
import { canAccessAs } from "../domain/access-policy";
import type { ChatViewer } from "../domain/types";

export function isAdminViewer(viewer: ChatViewer): boolean {
  return viewer.kind === "user" && viewer.role === "admin";
}

export function requireAdminViewer(
  viewer: ChatViewer,
): Extract<ChatViewer, { kind: "user" }> {
  if (viewer.kind !== "user" || viewer.role !== "admin") {
    throw new BusinessError(CHAT_NOT_PARTICIPANT);
  }
  return viewer;
}

/** ¿El token de invitado corresponde a un pedido de invitado? */
export async function guestOrderMatches(
  db: Queryable,
  token: string,
  orderId: string | null,
): Promise<boolean> {
  if (!orderId) return false;
  const order = await findOrderForChatByTokenHash(db, hashOpaqueToken(token));
  return order !== null && order.id === orderId && order.userId === null;
}

/**
 * Autorización por objeto del chat. Admin ve todo; dueño de la conversación
 * (`user_id`) accede; invitado accede con el token de la conversación o con el
 * token del pedido dueño del hilo. Nunca se confía en IDs del cliente.
 */
export async function canAccessConversation(
  db: Queryable,
  row: ConversationWithRefundRow,
  viewer: ChatViewer,
): Promise<boolean> {
  if (viewer.kind === "none") return false;
  if (viewer.kind === "user") {
    if (viewer.role === "admin") return true;
    return row.userId !== null && row.userId === viewer.userId;
  }
  if (!viewer.token) return false;
  if (
    canAccessAs(viewer, {
      userId: row.userId,
      accessTokenHash: row.accessTokenHash,
    })
  ) {
    return true;
  }
  return guestOrderMatches(db, viewer.token, row.orderId);
}

export async function requireConversationAccess(
  db: Queryable,
  conversationId: string,
  viewer: ChatViewer,
): Promise<ConversationWithRefundRow> {
  const row = await findConversationById(db, conversationId);
  if (!row) throw new BusinessError(CHAT_CONVERSATION_NOT_FOUND);
  if (!(await canAccessConversation(db, row, viewer))) {
    throw new BusinessError(CHAT_NOT_PARTICIPANT);
  }
  return row;
}

/** Variante admin: solo sesión admin, 404 si no existe (autorización por objeto). */
export async function requireAdminConversationAccess(
  db: Queryable,
  conversationId: string,
  viewer: ChatViewer,
): Promise<{ row: ConversationWithRefundRow; adminUserId: string }> {
  const admin = requireAdminViewer(viewer);
  const row = await findConversationById(db, conversationId);
  if (!row) throw new BusinessError(CHAT_CONVERSATION_NOT_FOUND);
  return { row, adminUserId: admin.userId };
}

export function orderAccessDenied(): BusinessError {
  return new BusinessError(CHAT_ORDER_ACCESS_DENIED);
}
