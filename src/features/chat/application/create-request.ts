import {
  CHAT_GENERAL_REQUIRES_SESSION,
  CHAT_NOTE_INVALID,
  CHAT_ORDER_ACCESS_DENIED,
  CHAT_TOPIC_INVALID,
} from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import type { Queryable } from "../../entrega/data/db";
import { checkRateLimit } from "../../../lib/rate-limit/memory-rate-limit";
import { generateOpaqueToken, hashOpaqueToken } from "../../../lib/tokens/opaque-token";
import {
  findItemForChat,
  findOpenByManualItem,
  findOpenByOrderIssue,
  findOpenGeneralByUser,
  findOrderForChatById,
  findOrderForChatByTokenHash,
  insertConversation,
  type ChatOrderRow,
  type ConversationWithRefundRow,
} from "../data/conversations";
import { normalizeNote } from "../domain/note-policy";
import { isChatTopic, validateTopic } from "../domain/topic-policy";
import { ChatRateLimitedError } from "../domain/errors";
import type { ChatRequestDTO, ChatTopic } from "../domain/types";
import { toChatRequestDTO } from "./dto";

export const CHAT_CREATE_LIMIT = 10;
export const CHAT_CREATE_WINDOW_MS = 60_000;

export type CreateRequestViewer =
  | { kind: "user"; userId: string; role: "customer" | "reseller" | "admin" }
  | { kind: "guest"; orderToken: string }
  | { kind: "none" };

export type CreateRequestInput = {
  topic: unknown;
  note?: unknown;
  orderId?: string | null;
  orderItemId?: string | null;
  viewer: CreateRequestViewer;
};

export type CreateRequestResult = {
  request: ChatRequestDTO;
  /** Plaintext del token de invitado: se devuelve UNA sola vez (nunca se persiste). */
  accessToken: string | null;
};

type ResolvedScope = {
  order: ChatOrderRow | null;
  orderItemId: string | null;
  itemStatus: string | null;
};

async function resolveScope(
  db: Queryable,
  input: CreateRequestInput,
  topic: ChatTopic,
): Promise<ResolvedScope> {
  if (topic === "general") {
    if (input.viewer.kind === "none") throw new BusinessError(CHAT_GENERAL_REQUIRES_SESSION);
    if (input.viewer.kind === "guest") throw new BusinessError(CHAT_GENERAL_REQUIRES_SESSION);
    if (input.orderId || input.orderItemId) throw new BusinessError(CHAT_TOPIC_INVALID);
    return { order: null, orderItemId: null, itemStatus: null };
  }

  if (input.viewer.kind === "none") throw new BusinessError(CHAT_ORDER_ACCESS_DENIED);

  if (input.viewer.kind === "guest") {
    const order = await findOrderForChatByTokenHash(
      db,
      hashOpaqueToken(input.viewer.orderToken),
    );
    if (!order || order.userId !== null) throw new BusinessError(CHAT_ORDER_ACCESS_DENIED);
    if (topic === "manual_request") {
      if (!input.orderItemId) throw new BusinessError(CHAT_TOPIC_INVALID);
      const item = await findItemForChat(db, input.orderItemId);
      if (!item || item.orderId !== order.id) throw new BusinessError(CHAT_ORDER_ACCESS_DENIED);
      return { order, orderItemId: item.id, itemStatus: item.fulfillmentStatus };
    }
    return { order, orderItemId: null, itemStatus: null };
  }

  if (topic === "order_issue") {
    if (!input.orderId) throw new BusinessError(CHAT_TOPIC_INVALID);
    const order = await findOrderForChatById(db, input.orderId);
    if (!order || order.userId !== input.viewer.userId) {
      throw new BusinessError(CHAT_ORDER_ACCESS_DENIED);
    }
    return { order, orderItemId: null, itemStatus: null };
  }

  // manual_request de usuario registrado: el ítem manda (y fija el pedido).
  if (!input.orderItemId) throw new BusinessError(CHAT_TOPIC_INVALID);
  const item = await findItemForChat(db, input.orderItemId);
  if (!item) throw new BusinessError(CHAT_TOPIC_INVALID);
  const order = await findOrderForChatById(db, item.orderId);
  if (!order || order.userId !== input.viewer.userId) {
    throw new BusinessError(CHAT_ORDER_ACCESS_DENIED);
  }
  return { order, orderItemId: item.id, itemStatus: item.fulfillmentStatus };
}

async function findExistingOpen(
  db: Queryable,
  topic: ChatTopic,
  input: CreateRequestInput,
  scope: ResolvedScope,
): Promise<ConversationWithRefundRow | null> {
  if (topic === "general" && input.viewer.kind === "user") {
    return findOpenGeneralByUser(db, input.viewer.userId);
  }
  if (topic === "order_issue" && scope.order) {
    return findOpenByOrderIssue(db, scope.order.id);
  }
  if (topic === "manual_request" && scope.orderItemId) {
    return findOpenByManualItem(db, scope.orderItemId);
  }
  return null;
}

/**
 * `create_request` (design §6.5). Autoriza tema/pedido/ítem antes de escribir,
 * valida la nota, respeta rate limit y devuelve la solicitud abierta existente
 * ante una violación de unicidad (idempotente). NO escribe `messages`.
 */
export async function createRequest(
  db: Queryable,
  input: CreateRequestInput,
): Promise<CreateRequestResult> {
  if (!isChatTopic(input.topic)) throw new BusinessError(CHAT_TOPIC_INVALID);
  const topic = input.topic;

  const note = normalizeNote(input.note);
  if (!note.ok) throw new BusinessError(CHAT_NOTE_INVALID);

  const scope = await resolveScope(db, input, topic);
  const decision = validateTopic({
    topic,
    hasSession: input.viewer.kind === "user",
    orderStatus: scope.order?.status ?? null,
    itemStatus: scope.itemStatus,
  });
  if (!decision.ok) throw new BusinessError(decision.code);

  const actorKey =
    input.viewer.kind === "user"
      ? `chat:create:user:${input.viewer.userId}`
      : `chat:create:order:${scope.order?.id ?? "unknown"}`;
  const limit = checkRateLimit({
    key: actorKey,
    limit: CHAT_CREATE_LIMIT,
    windowMs: CHAT_CREATE_WINDOW_MS,
  });
  if (!limit.allowed) throw new ChatRateLimitedError(limit.retryAfterSec);

  const guest = input.viewer.kind === "guest";
  const token = guest ? generateOpaqueToken() : null;

  const inserted = await insertConversation(db, {
    userId: input.viewer.kind === "user" ? input.viewer.userId : null,
    guestEmail: guest ? (scope.order?.guestEmail ?? null) : null,
    orderId: scope.order?.id ?? null,
    orderItemId: scope.orderItemId,
    topic,
    note: note.note,
    accessTokenHash: token ? token.hash : null,
  });

  if (inserted) {
    return {
      request: toChatRequestDTO({
        ...inserted,
        closedByEmail: null,
        clientAnonymized: false,
        closedByAnonymized: false,
        refundId: null,
        refundStatus: null,
        refundAmountBob: null,
        refundDestination: null,
        refundProcessedAt: null,
        orderCode: null,
        clientEmail: scope.order?.guestEmail ?? null,
      }),
      accessToken: token?.plaintext ?? null,
    };
  }

  const existing = await findExistingOpen(db, topic, input, scope);
  if (!existing) throw new BusinessError(CHAT_TOPIC_INVALID);
  // El plaintext del token no se puede recuperar: el invitado conserva el que recibió.
  return { request: toChatRequestDTO(existing), accessToken: null };
}
