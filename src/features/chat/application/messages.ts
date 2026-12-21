import { z } from "zod";
import {
  CHAT_CONVERSATION_CLOSED,
  CHAT_CONVERSATION_NOT_FOUND,
  CHAT_TOPIC_INVALID,
  ORDER_NOT_FOUND,
  VALIDATION_FAILED,
} from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import type { Queryable } from "../../entrega/data/db";
import { insertAudit } from "../../entrega/data/audit";
import { checkRateLimit } from "../../../lib/rate-limit/memory-rate-limit";
import {
  findConversationById,
  findOrderForChatById,
} from "../data/conversations";
import { listAwaitingManualItemsByOrder } from "../data/delivery";
import {
  findOpenConversationByOrder,
  findOpenConversationByOrderItem,
  insertImageMessage,
  insertMessage,
  insertThreadConversation,
  listMessages,
  touchConversation,
  type MessageRow,
} from "../data/messages";
import { ChatRateLimitedError } from "../domain/errors";
import {
  decodeMessageCursor,
  encodeMessageCursor,
  type MessageCursor,
} from "../domain/message-cursor";
import { normalizeImageCaption, normalizeMessageBody } from "../domain/message-policy";
import type {
  ChatAdminRequestDTO,
  ChatMessageDTO,
  ChatMessagesPageDTO,
  ChatRequestDTO,
  ChatViewer,
} from "../domain/types";
import {
  isAdminViewer,
  requireAdminViewer,
  requireConversationAccess,
} from "./access";
import { toChatAdminRequestDTO, toChatRequestDTO, toMessageDTO } from "./dto";
import {
  assertChatImage,
  normalizeChatImageAttachment,
  type ChatImageAttachment,
} from "./images";

export const CHAT_MESSAGE_LIMIT = 30;
export const CHAT_MESSAGE_WINDOW_MS = 60_000;
export const CHAT_MESSAGE_PAGE_DEFAULT = 30;
export const CHAT_MESSAGE_PAGE_MAX = 50;

function parseCursorParam(raw: string | null | undefined): MessageCursor | undefined {
  if (raw === undefined || raw === null || raw === "") return undefined;
  const parsed = decodeMessageCursor(raw);
  if (!parsed) throw new BusinessError(VALIDATION_FAILED);
  return parsed;
}

export type SendMessageInput = {
  conversationId: string;
  viewer: ChatViewer;
  body?: unknown;
  image?: unknown;
  correlationId?: string | null;
};

/**
 * Envía mensaje al hilo abierto. Acepta:
 * - texto: `body` 1..4000 (regla actual).
 * - imagen: `image` allowlist + `body` caption opcional 0..4000.
 * Autoriza viewer (dueño/admin/tokens invitado/order), rate limit por actor y
 * audita envíos admin sin contenido.
 */
export async function sendMessage(
  db: Queryable,
  input: SendMessageInput,
): Promise<ChatMessageDTO> {
  const row = await requireConversationAccess(db, input.conversationId, input.viewer);
  if (row.status !== "open") throw new BusinessError(CHAT_CONVERSATION_CLOSED);

  const hasImage = input.image !== undefined && input.image !== null;
  let image: ChatImageAttachment | null = null;
  let body = "";
  if (hasImage) {
    image = assertChatImage(normalizeChatImageAttachment(input.image));
    const caption = normalizeImageCaption(input.body);
    if (!caption.ok) throw new BusinessError(caption.code);
    body = caption.body;
  } else {
    const normalized = normalizeMessageBody(input.body);
    if (!normalized.ok) throw new BusinessError(normalized.code);
    body = normalized.body;
  }

  const isAdmin = isAdminViewer(input.viewer);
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

  const senderUserId = input.viewer.kind === "user" ? input.viewer.userId : null;
  const senderType = isAdmin ? "admin" : "customer";

  const inserted: MessageRow = image
    ? await insertImageMessage(db, {
        conversationId: row.id,
        senderType,
        senderUserId,
        body,
        publicId: image.publicId,
        version: image.version,
        width: image.width,
        height: image.height,
        format: image.format,
        bytes: image.bytes,
      })
    : await insertMessage(db, {
        conversationId: row.id,
        senderType,
        senderUserId,
        body,
      });
  await touchConversation(db, row.id);

  if (isAdmin) {
    await insertAudit(db, {
      actorType: "user",
      actorUserId: input.viewer.kind === "user" ? input.viewer.userId : null,
      action: "chat.message_sent",
      entityType: "conversation",
      entityId: row.id,
      after: { senderType: "admin", messageId: inserted.id, kind: inserted.kind },
      correlationId: input.correlationId ?? null,
    });
  }

  return toMessageDTO(inserted, { isAdmin, editable: false });
}

export type ListMessagesInput = {
  conversationId: string;
  viewer: ChatViewer;
  limit?: number;
  before?: string | null;
  after?: string | null;
};

async function awaitingItemIdsForEditable(
  db: Queryable,
  input: { row: { orderId: string | null; status: string }; isAdmin: boolean },
): Promise<Set<string>> {
  if (!input.isAdmin || input.row.status !== "open" || !input.row.orderId) {
    return new Set();
  }
  const items = await listAwaitingManualItemsByOrder(db, input.row.orderId);
  return new Set(items.map((item) => item.id));
}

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

  const isAdmin = isAdminViewer(input.viewer);
  const [page, awaitingIds] = await Promise.all([
    listMessages(db, {
      conversationId: row.id,
      limit,
      before,
      after,
    }),
    awaitingItemIdsForEditable(db, { row, isAdmin }),
  ]);

  return {
    items: page.items.map((message) =>
      toMessageDTO(message, {
        isAdmin,
        editable:
          isAdmin &&
          row.status === "open" &&
          message.kind === "delivery" &&
          message.orderItemId !== null &&
          awaitingIds.has(message.orderItemId),
      }),
    ),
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
 * del pedido/ítem manual pendiente o crea uno nuevo con el dueño del pedido, y
 * registra la primera nota admin como mensaje. Audita sin contenido.
 */
export async function startAdminConversation(
  db: Queryable,
  input: StartAdminConversationInput,
): Promise<StartAdminConversationResult> {
  const admin = requireAdminViewer(input.viewer);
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

  const awaiting = await listAwaitingManualItemsByOrder(db, order.id);
  const manualItem = awaiting[0] ?? null;
  let conversationId: string | null = null;
  let topic: "order_issue" | "manual_request" = "order_issue";

  if (manualItem) {
    topic = "manual_request";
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
      orderItemId: manualItem?.id ?? null,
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
    message: toMessageDTO(messageRow, { isAdmin: true, editable: false }),
  };
}

/** Lectura de la cabecera del hilo para el cliente (DTO allowlist de cliente). */
export async function getConversationForThread(
  db: Queryable,
  input: { conversationId: string; viewer: ChatViewer },
): Promise<ChatRequestDTO> {
  const row = await requireConversationAccess(db, input.conversationId, input.viewer);
  return toChatRequestDTO(row, isAdminViewer(input.viewer));
}

/** Lectura de la cabecera del hilo para la bandeja admin (DTO admin). */
export async function getAdminConversation(
  db: Queryable,
  input: { conversationId: string; viewer: ChatViewer },
): Promise<ChatAdminRequestDTO> {
  requireAdminViewer(input.viewer);
  const row = await findConversationById(db, input.conversationId);
  if (!row) throw new BusinessError(CHAT_CONVERSATION_NOT_FOUND);
  return toChatAdminRequestDTO(row);
}

