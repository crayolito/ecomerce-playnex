import { z } from "zod";
import {
  CHAT_CONVERSATION_CLOSED,
  CHAT_CONVERSATION_NOT_FOUND,
  CHAT_NOT_PARTICIPANT,
  CHAT_TOPIC_INVALID,
  ORDER_NOT_FOUND,
  VALIDATION_FAILED,
} from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import type { Queryable } from "../../entrega/data/db";
import { insertAudit } from "../../entrega/data/audit";
import { hashOpaqueToken } from "../../../lib/tokens/opaque-token";
import { checkRateLimit } from "../../../lib/rate-limit/memory-rate-limit";
import {
  findConversationById,
  findOrderForChatById,
  findOrderForChatByTokenHash,
  type ConversationWithRefundRow,
} from "../data/conversations";
import {
  findAwaitingManualItemForOrder,
  findOpenConversationByOrder,
  findOpenConversationByOrderItem,
  insertMessage,
  insertThreadConversation,
  listMessages,
  touchConversation,
  type MessageRow,
} from "../data/messages";
import { canAccessAs } from "../domain/access-policy";
import { ChatRateLimitedError } from "../domain/errors";
import {
  decodeMessageCursor,
  encodeMessageCursor,
  type MessageCursor,
} from "../domain/message-cursor";
import { normalizeMessageBody } from "../domain/message-policy";
import type {
  ChatAdminRequestDTO,
  ChatMessageDTO,
  ChatMessagesPageDTO,
  ChatRequestDTO,
  ChatViewer,
} from "../domain/types";
import { toChatAdminRequestDTO, toChatRequestDTO } from "./dto";

export const CHAT_MESSAGE_LIMIT = 30;
export const CHAT_MESSAGE_WINDOW_MS = 60_000;
export const CHAT_MESSAGE_PAGE_DEFAULT = 30;
export const CHAT_MESSAGE_PAGE_MAX = 50;

function toMessageDTO(row: MessageRow): ChatMessageDTO {
  return {
    id: row.id,
    senderType: row.senderType,
    body: row.body,
    createdAt: row.createdAt.toISOString(),
    readAt: row.readAt ? row.readAt.toISOString() : null,
  };
}

/**
 * Autorización por objeto del chat. Admin ve todo; dueño de la conversación
 * (`user_id`) accede; invitado accede con el token de la conversación o con el
 * token del pedido dueño del pedido (si el pedido es de invitado). Nunca se
 * confía en IDs del cliente.
 */
async function canAccessConversation(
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
  // Token de la conversación (compatibilidad con `getRequest` y solicitudes).
  if (
    canAccessAs(viewer, {
      userId: row.userId,
      accessTokenHash: row.accessTokenHash,
    })
  ) {
    return true;
  }
  // Token del pedido: el invitado dueño ve/responder los hilos de SU pedido.
  if (!row.orderId) return false;
  const order = await findOrderForChatByTokenHash(
    db,
    hashOpaqueToken(viewer.token),
  );
  return order !== null && order.id === row.orderId && order.userId === null;
}

async function requireConversationAccess(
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

function requireAdmin(viewer: ChatViewer): Extract<ChatViewer, { kind: "user" }> {
  if (viewer.kind !== "user" || viewer.role !== "admin") {
    throw new BusinessError(CHAT_NOT_PARTICIPANT);
  }
  return viewer;
}

function parseCursorParam(raw: string | null | undefined): MessageCursor | undefined {
  if (raw === undefined || raw === null || raw === "") return undefined;
  const parsed = decodeMessageCursor(raw);
  if (!parsed) throw new BusinessError(VALIDATION_FAILED);
  return parsed;
}

export type SendMessageInput = {
  conversationId: string;
  viewer: ChatViewer;
  body: unknown;
  correlationId?: string | null;
};

export async function sendMessage(
  db: Queryable,
  input: SendMessageInput,
): Promise<ChatMessageDTO> {
  const row = await requireConversationAccess(db, input.conversationId, input.viewer);
  if (row.status !== "open") throw new BusinessError(CHAT_CONVERSATION_CLOSED);

  const normalized = normalizeMessageBody(input.body);
  if (!normalized.ok) throw new BusinessError(normalized.code);

  const actorKey =
    input.viewer.kind === "user"
      ? `chat:send:${row.id}:user:${input.viewer.userId}`
      : `chat:send:${row.id}:guest`;
  const limit = checkRateLimit({
    key: actorKey,
    limit: CHAT_MESSAGE_LIMIT,
    windowMs: CHAT_MESSAGE_WINDOW_MS,
  });
  if (!limit.allowed) throw new ChatRateLimitedError(limit.retryAfterSec);

  const isAdmin = input.viewer.kind === "user" && input.viewer.role === "admin";
  const senderUserId =
    input.viewer.kind === "user" ? input.viewer.userId : null;

  const inserted = await insertMessage(db, {
    conversationId: row.id,
    senderType: isAdmin ? "admin" : "customer",
    senderUserId,
    body: normalized.body,
  });
  await touchConversation(db, row.id);

  if (isAdmin) {
    await insertAudit(db, {
      actorType: "user",
      actorUserId: input.viewer.kind === "user" ? input.viewer.userId : null,
      action: "chat.message_sent",
      entityType: "conversation",
      entityId: row.id,
      after: { senderType: "admin", messageId: inserted.id },
      correlationId: input.correlationId ?? null,
    });
  }

  return toMessageDTO(inserted);
}

export type ListMessagesInput = {
  conversationId: string;
  viewer: ChatViewer;
  limit?: number;
  before?: string | null;
  after?: string | null;
};

export async function listMessagesForConversation(
  db: Queryable,
  input: ListMessagesInput,
): Promise<ChatMessagesPageDTO> {
  const row = await requireConversationAccess(db, input.conversationId, input.viewer);
  if (input.before && input.after) throw new BusinessError(VALIDATION_FAILED);
  const before = parseCursorParam(input.before);
  const after = parseCursorParam(input.after);
  const rawLimit = input.limit ?? CHAT_MESSAGE_PAGE_DEFAULT;
  const limit = Math.min(
    Math.max(Number.isFinite(rawLimit) ? Math.trunc(rawLimit) : CHAT_MESSAGE_PAGE_DEFAULT, 1),
    CHAT_MESSAGE_PAGE_MAX,
  );

  const page = await listMessages(db, {
    conversationId: row.id,
    limit,
    before,
    after,
  });

  return {
    items: page.items.map(toMessageDTO),
    nextCursor: page.nextCursor ? encodeMessageCursor(page.nextCursor) : null,
    hasMore: page.hasMore,
  };
}

export type StartAdminConversationInput = {
  viewer: ChatViewer;
  orderId: string;
  message: unknown;
  correlationId?: string | null;
};

export type StartAdminConversationResult = {
  conversationId: string;
  reused: boolean;
  message: ChatMessageDTO;
};

const orderIdSchema = z.uuid();

/**
 * Inicio de conversación por admin desde un pedido: reutiliza el hilo abierto
 * del ítem manual pendiente (o del pedido) o crea uno nuevo con el dueño del
 * pedido, y registra la primera nota admin como mensaje. Audita sin contenido.
 */
export async function startAdminConversation(
  db: Queryable,
  input: StartAdminConversationInput,
): Promise<StartAdminConversationResult> {
  const admin = requireAdmin(input.viewer);
  if (!orderIdSchema.safeParse(input.orderId).success) {
    throw new BusinessError(CHAT_TOPIC_INVALID);
  }
  const normalized = normalizeMessageBody(input.message);
  if (!normalized.ok) throw new BusinessError(normalized.code);

  const rate = checkRateLimit({
    key: `chat:admin-start:${admin.userId}`,
    limit: CHAT_MESSAGE_LIMIT,
    windowMs: CHAT_MESSAGE_WINDOW_MS,
  });
  if (!rate.allowed) throw new ChatRateLimitedError(rate.retryAfterSec);

  const order = await findOrderForChatById(db, input.orderId);
  if (!order) throw new BusinessError(ORDER_NOT_FOUND);
  if (!order.userId && !order.guestEmail) throw new BusinessError(CHAT_TOPIC_INVALID);

  const manualItem = await findAwaitingManualItemForOrder(db, order.id);
  let conversationId: string | null = null;
  let topic: "order_issue" | "manual_request" = "order_issue";
  let orderItemId: string | null = null;

  if (manualItem) {
    topic = "manual_request";
    orderItemId = manualItem.id;
    const existing = await findOpenConversationByOrderItem(db, manualItem.id);
    conversationId = existing?.id ?? null;
  } else {
    const existing = await findOpenConversationByOrder(db, order.id);
    conversationId = existing?.id ?? null;
  }

  const reused = conversationId !== null;
  if (!conversationId) {
    conversationId = await insertThreadConversation(db, {
      userId: order.userId,
      guestEmail: order.userId ? null : order.guestEmail,
      orderId: order.id,
      orderItemId,
      topic,
    });
  }

  const messageRow = await insertMessage(db, {
    conversationId,
    senderType: "admin",
    senderUserId: admin.userId,
    body: normalized.body,
  });
  await touchConversation(db, conversationId);

  await insertAudit(db, {
    actorType: "user",
    actorUserId: admin.userId,
    action: "chat.admin_conversation_started",
    entityType: "conversation",
    entityId: conversationId,
    after: { via: "admin", reused, topic },
    correlationId: input.correlationId ?? null,
  });

  return {
    conversationId,
    reused,
    message: toMessageDTO(messageRow),
  };
}

/** Lectura de la cabecera del hilo para el cliente (DTO allowlist de cliente). */
export async function getConversationForThread(
  db: Queryable,
  input: { conversationId: string; viewer: ChatViewer },
): Promise<ChatRequestDTO> {
  const row = await requireConversationAccess(db, input.conversationId, input.viewer);
  return toChatRequestDTO(row);
}

/** Lectura de la cabecera del hilo para la bandeja admin (DTO admin). */
export async function getAdminConversation(
  db: Queryable,
  input: { conversationId: string; viewer: ChatViewer },
): Promise<ChatAdminRequestDTO> {
  requireAdmin(input.viewer);
  const row = await findConversationById(db, input.conversationId);
  if (!row) throw new BusinessError(CHAT_CONVERSATION_NOT_FOUND);
  return toChatAdminRequestDTO(row);
}
