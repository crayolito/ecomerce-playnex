import {
  CHAT_CONVERSATION_CLOSED,
  CHAT_TOPIC_INVALID,
  DELIVERY_ALREADY_DONE,
  DELIVERY_CONTENT_INVALID,
  DELIVERY_DRAFT_INVALID,
  DELIVERY_DRAFT_MISSING,
  DELIVERY_ITEM_NOT_MANUAL,
  VALIDATION_FAILED,
} from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import { checkRateLimit } from "../../../lib/rate-limit/memory-rate-limit";
import type { Queryable } from "../../entrega/data/db";
import { insertAudit } from "../../entrega/data/audit";
import { lockItemById } from "../../entrega/data/order-items";
import { lockOrderForUpdate } from "../../entrega/data/orders";
import { deliverManual } from "../../entrega/application/deliver-manual";
import { findConversationById } from "../data/conversations";
import {
  listAwaitingManualItemsByOrder,
  type ManualChatItemRow,
} from "../data/delivery";
import {
  findDeliveryMessageByItem,
  insertDeliveryMessage,
  listDeliveryMessagesByConversation,
  touchConversation,
  updateDeliveryMessage,
  type MessageRow,
} from "../data/messages";
import {
  assertDeliveryBodyFits,
  deliveryFieldsToRows,
  formatDeliveryBody,
  normalizeAccountPool,
  normalizeCodePool,
  parseStoredDeliveryFields,
} from "../domain/delivery";
import { ChatRateLimitedError } from "../domain/errors";
import type {
  ChatDeliveryContextDTO,
  ChatDeliveryContextItemDTO,
  ChatDeliveryDraftDTO,
  ChatDeliveryFields,
  ChatMessageDTO,
  ChatViewer,
} from "../domain/types";
import { requireAdminConversationAccess } from "./access";
import { toMessageDTO } from "./dto";

export const CHAT_DELIVERY_LIMIT = 60;
export const CHAT_DELIVERY_WINDOW_MS = 60_000;

function enforceAdminRateLimit(key: string): void {
  const limit = checkRateLimit({
    key,
    limit: CHAT_DELIVERY_LIMIT,
    windowMs: CHAT_DELIVERY_WINDOW_MS,
  });
  if (!limit.allowed) throw new ChatRateLimitedError(limit.retryAfterSec);
}

function draftableType(
  item: { manualFulfillmentType: string | null },
): "code_pool" | "account_pool" {
  if (item.manualFulfillmentType === "code_pool") return "code_pool";
  if (item.manualFulfillmentType === "account_pool") return "account_pool";
  throw new BusinessError(DELIVERY_ITEM_NOT_MANUAL);
}

function assertDraftMessageBody(body: string): void {
  if (!assertDeliveryBodyFits(body)) throw new BusinessError(DELIVERY_DRAFT_INVALID);
}

export type SendManualDeliveryDraftInput = {
  conversationId: string;
  viewer: ChatViewer;
  orderItemId: unknown;
  codes?: unknown;
  accounts?: unknown;
  correlationId?: string | null;
};

/**
 * S7 (a): borrador de entrega de un ítem en el hilo `manual_request` del
 * pedido. Admin-only, TX (el caller abre la TX). Un único mensaje `delivery`
 * por ítem: si existe se actualiza (`edited_at=now()`) mientras el ítem siga
 * `awaiting_manual`; si no, se inserta. Valida cantidad exacta, tipo de ítem y
 * ausencia de campos del otro tipo. Audita sin contenido.
 */
export async function sendManualDeliveryDraft(
  db: Queryable,
  input: SendManualDeliveryDraftInput,
): Promise<ChatMessageDTO> {
  const { row, adminUserId } = await requireAdminConversationAccess(
    db,
    input.conversationId,
    input.viewer,
  );
  if (row.topic !== "manual_request" || !row.orderId) {
    throw new BusinessError(CHAT_TOPIC_INVALID);
  }
  if (typeof input.orderItemId !== "string" || input.orderItemId.length === 0) {
    throw new BusinessError(VALIDATION_FAILED);
  }
  enforceAdminRateLimit(`chat:delivery-draft:${adminUserId}`);

  // Serializa con `complete` y con otros borradores: pedido → ítem.
  const order = await lockOrderForUpdate(db, row.orderId);
  if (!order) throw new BusinessError(CHAT_TOPIC_INVALID);
  const item = await lockItemById(db, input.orderItemId);
  if (!item || item.orderId !== row.orderId || item.fulfillmentType !== "manual_chat") {
    throw new BusinessError(DELIVERY_ITEM_NOT_MANUAL);
  }
  if (item.fulfillmentStatus === "delivered") {
    throw new BusinessError(DELIVERY_ALREADY_DONE);
  }
  if (item.fulfillmentStatus !== "awaiting_manual") {
    throw new BusinessError(DELIVERY_ITEM_NOT_MANUAL);
  }
  const freshConversation = await findConversationById(db, row.id);
  if (!freshConversation || freshConversation.status !== "open") {
    throw new BusinessError(CHAT_CONVERSATION_CLOSED);
  }

  const type = draftableType(item);
  if (type === "code_pool") {
    if (input.accounts !== undefined) throw new BusinessError(DELIVERY_DRAFT_INVALID);
    const normalized = normalizeCodePool(input.codes, item.quantity);
    if (!normalized) throw new BusinessError(DELIVERY_DRAFT_INVALID);
    return persistDraft(db, {
      conversationId: row.id,
      adminUserId,
      item,
      fields: normalized,
      correlationId: input.correlationId ?? null,
    });
  }
  if (input.codes !== undefined) throw new BusinessError(DELIVERY_DRAFT_INVALID);
  const normalized = normalizeAccountPool(input.accounts, item.quantity);
  if (!normalized) throw new BusinessError(DELIVERY_DRAFT_INVALID);
  return persistDraft(db, {
    conversationId: row.id,
    adminUserId,
    item,
    fields: normalized,
    correlationId: input.correlationId ?? null,
  });
}

async function persistDraft(
  db: Queryable,
  input: {
    conversationId: string;
    adminUserId: string;
    item: { id: string; productTitle: string; quantity: number };
    fields: ChatDeliveryFields;
    correlationId: string | null;
  },
): Promise<ChatMessageDTO> {
  const body = formatDeliveryBody(input.item.productTitle, input.fields);
  assertDraftMessageBody(body);

  const existing = await findDeliveryMessageByItem(db, input.item.id);
  if (existing && existing.conversationId !== input.conversationId) {
    // No se mueve ni se edita un mensaje de otro hilo.
    throw new BusinessError(DELIVERY_DRAFT_INVALID);
  }

  let saved: MessageRow | null;
  let action: "chat.delivery_draft_sent" | "chat.delivery_draft_updated";
  if (existing) {
    saved = await updateDeliveryMessage(db, {
      messageId: existing.id,
      senderUserId: input.adminUserId,
      body,
      deliveryFields: input.fields,
    });
    if (!saved) throw new BusinessError(DELIVERY_DRAFT_INVALID);
    action = "chat.delivery_draft_updated";
  } else {
    saved = await insertDeliveryMessage(db, {
      conversationId: input.conversationId,
      senderUserId: input.adminUserId,
      body,
      orderItemId: input.item.id,
      deliveryFields: input.fields,
    });
    action = "chat.delivery_draft_sent";
  }
  await touchConversation(db, input.conversationId);

  await insertAudit(db, {
    actorType: "user",
    actorUserId: input.adminUserId,
    action,
    entityType: "conversation",
    entityId: input.conversationId,
    after: { orderItemId: input.item.id, messageId: saved.id },
    correlationId: input.correlationId,
  });

  return toMessageDTO(saved, { isAdmin: true, editable: true });
}

export type CompleteManualDeliveryInput = {
  conversationId: string;
  viewer: ChatViewer;
  orderItemId: unknown;
  ip: string | null;
  correlationId?: string | null;
};

export type CompleteManualDeliveryResult = {
  orderId: string;
  itemId: string;
  deliveryId: string;
  conversationClosed: boolean;
};

/**
 * S7 (b): completa la entrega desde el borrador `delivery` del chat. Admin-only,
 * TX con locks pedido → ítem. Lee `delivery_fields` del servidor (nunca del
 * body), cifra el contenido en `deliveries` con el formato de campos existente,
 * marca el ítem `delivered`, recalcula el estado del pedido, audita sin
 * contenido, NO duplica mensaje de entrega y cierra el hilo con `closeOnResolve`
 * sólo si ya no quedan ítems `awaiting_manual` en el pedido.
 *
 * Concurrencia: la segunda ejecución espera el lock y recibe
 * `DELIVERY_ALREADY_DONE` sin insertar otra fila en `deliveries`.
 */
export async function completeManualDeliveryFromChat(
  db: Queryable,
  input: CompleteManualDeliveryInput,
): Promise<CompleteManualDeliveryResult> {
  const { row, adminUserId } = await requireAdminConversationAccess(
    db,
    input.conversationId,
    input.viewer,
  );
  if (row.topic !== "manual_request" || !row.orderId) {
    throw new BusinessError(CHAT_TOPIC_INVALID);
  }
  if (typeof input.orderItemId !== "string" || input.orderItemId.length === 0) {
    throw new BusinessError(VALIDATION_FAILED);
  }
  enforceAdminRateLimit(`chat:delivery-complete:${adminUserId}`);

  const order = await lockOrderForUpdate(db, row.orderId);
  if (!order) throw new BusinessError(CHAT_TOPIC_INVALID);
  const item = await lockItemById(db, input.orderItemId);
  if (!item || item.orderId !== row.orderId || item.fulfillmentType !== "manual_chat") {
    throw new BusinessError(DELIVERY_ITEM_NOT_MANUAL);
  }
  // Idempotencia S7: un reintento sobre la misma entrega (aunque el hilo ya se
  // haya cerrado por resolución) responde DELIVERY_ALREADY_DONE.
  if (item.fulfillmentStatus === "delivered") {
    throw new BusinessError(DELIVERY_ALREADY_DONE);
  }
  if (item.fulfillmentStatus !== "awaiting_manual") {
    throw new BusinessError(DELIVERY_ITEM_NOT_MANUAL);
  }
  {
    const fresh = await findConversationById(db, row.id);
    if (!fresh || fresh.status !== "open") throw new BusinessError(CHAT_CONVERSATION_CLOSED);
  }
  const type = draftableType(item);

  const draft = await findDeliveryMessageByItem(db, item.id);
  if (!draft || draft.conversationId !== row.id) {
    throw new BusinessError(DELIVERY_DRAFT_MISSING);
  }
  const fields = parseStoredDeliveryFields(draft.deliveryFields, type, item.quantity);
  if (!fields) throw new BusinessError(DELIVERY_DRAFT_INVALID);

  const rows = deliveryFieldsToRows(fields);
  if (rows.length === 0) throw new BusinessError(DELIVERY_CONTENT_INVALID);

  const delivered = await deliverManual(db, {
    itemId: item.id,
    actorUserId: adminUserId,
    fields: rows,
    fromChat: true,
    ip: input.ip,
    correlationId: input.correlationId ?? null,
  });

  const conversation = await findConversationById(db, row.id);
  const conversationClosed = conversation?.status === "closed";

  await insertAudit(db, {
    actorType: "user",
    actorUserId: adminUserId,
    action: "chat.delivery_completed",
    entityType: "conversation",
    entityId: row.id,
    after: {
      orderItemId: item.id,
      deliveryId: delivered.deliveryId,
      conversationClosed,
    },
    ip: input.ip,
    correlationId: input.correlationId ?? null,
  });

  return {
    orderId: delivered.orderId,
    itemId: delivered.itemId,
    deliveryId: delivered.deliveryId,
    conversationClosed,
  };
}

function toDraftDTO(
  message: MessageRow | undefined,
  item: ManualChatItemRow,
): ChatDeliveryDraftDTO | null {
  if (!message || !message.deliveryFields) return null;
  if (item.manualFulfillmentType !== "code_pool" && item.manualFulfillmentType !== "account_pool") {
    return null;
  }
  const parsed = parseStoredDeliveryFields(
    message.deliveryFields,
    item.manualFulfillmentType,
    item.quantity,
  );
  if (!parsed) return null;
  return {
    messageId: message.id,
    fields: parsed,
    updatedAt: (message.editedAt ?? message.createdAt).toISOString(),
  };
}

/**
 * S7 (d): contexto admin de entrega del hilo `manual_request`: ítems
 * `awaiting_manual` del pedido con su borrador actual (para prellenar el modal)
 * y si pueden completarse. Nunca expone contenido a roles no admin.
 */
export async function getManualDeliveryContext(
  db: Queryable,
  input: { conversationId: string; viewer: ChatViewer },
): Promise<ChatDeliveryContextDTO> {
  const { row } = await requireAdminConversationAccess(
    db,
    input.conversationId,
    input.viewer,
  );
  if (row.topic !== "manual_request" || !row.orderId) {
    throw new BusinessError(CHAT_TOPIC_INVALID);
  }
  const [items, messages] = await Promise.all([
    listAwaitingManualItemsByOrder(db, row.orderId),
    listDeliveryMessagesByConversation(db, row.id),
  ]);
  const byItem = new Map<string, MessageRow>();
  for (const message of messages) {
    if (message.orderItemId && !byItem.has(message.orderItemId)) {
      byItem.set(message.orderItemId, message);
    }
  }
  const dtoItems: ChatDeliveryContextItemDTO[] = items.map((item) => {
    const message = byItem.get(item.id);
    const draft = toDraftDTO(message, item);
    const draftable =
      item.manualFulfillmentType === "code_pool" ||
      item.manualFulfillmentType === "account_pool";
    return {
      orderItemId: item.id,
      productTitle: item.productTitle,
      variantName: item.variantName,
      manualFulfillmentType:
        item.manualFulfillmentType === "code_pool" ||
        item.manualFulfillmentType === "account_pool" ||
        item.manualFulfillmentType === "manual_topup"
          ? item.manualFulfillmentType
          : null,
      quantity: item.quantity,
      hasDraft: message !== undefined,
      draft,
      canComplete: row.status === "open" && draftable && draft !== null,
    };
  });
  return {
    conversationId: row.id,
    orderId: row.orderId,
    items: dtoItems,
  };
}
