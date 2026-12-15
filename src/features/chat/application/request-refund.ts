import type { PoolClient } from "pg";
import {
  CHAT_CONVERSATION_CLOSED,
  CHAT_CONVERSATION_NOT_FOUND,
  CHAT_NOTE_INVALID,
  CHAT_NOT_PARTICIPANT,
  CHAT_TOPIC_INVALID,
  REFUND_ITEM_NOT_IN_ORDER,
  VALIDATION_FAILED,
} from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import { checkRateLimit } from "../../../lib/rate-limit/memory-rate-limit";
import { insertAudit } from "../../entrega/data/audit";
import { findConversationById, findItemForChat } from "../data/conversations";
import { canAccessAs } from "../domain/access-policy";
import { ChatRateLimitedError } from "../domain/errors";
import { normalizeNote } from "../domain/note-policy";
import type { ChatViewer } from "../domain/types";
import type { PaymentRefundPort } from "../ports/payment-refund-port";

export const CHAT_REFUND_LIMIT = 10;
export const CHAT_REFUND_WINDOW_MS = 60_000;

/** AC-C14(b): E.164 del contacto opcional del invitado. */
const E164_RE = /^\+[1-9][0-9]{7,14}$/;

export type RequestRefundView = {
  refundId: string;
  orderItemId: string;
  status: "requested";
};

/**
 * `refund_request` (design §6.5, AC-C10/AC-C13/AC-C14): solicitud por ítem.
 * No abre TX (la aporta el llamador), no calcula dinero, no acredita ni marca
 * `done`; solo delega en Pagos y registra la revisión del admin si el ítem ya
 * se entregó.
 */
export async function requestRefund(
  db: PoolClient,
  input: {
    conversationId: string;
    orderItemId: string;
    note?: unknown;
    guestWhatsapp?: unknown;
    viewer: ChatViewer;
    port: PaymentRefundPort;
    correlationId?: string | null;
  },
): Promise<RequestRefundView> {
  const conversation = await findConversationById(db, input.conversationId);
  if (!conversation) throw new BusinessError(CHAT_CONVERSATION_NOT_FOUND);
  if (
    !canAccessAs(input.viewer, {
      userId: conversation.userId,
      accessTokenHash: conversation.accessTokenHash,
    })
  ) {
    throw new BusinessError(CHAT_NOT_PARTICIPANT);
  }
  if (conversation.status !== "open") {
    throw new BusinessError(CHAT_CONVERSATION_CLOSED);
  }
  // Conversación `general`: no hay pedido al que pedirle un reembolso.
  if (conversation.orderId === null) throw new BusinessError(CHAT_TOPIC_INVALID);

  const note = normalizeNote(input.note);
  if (!note.ok) throw new BusinessError(CHAT_NOTE_INVALID);

  const actorKey =
    input.viewer.kind === "user"
      ? `chat:refund:${conversation.id}:user:${input.viewer.userId}`
      : `chat:refund:${conversation.id}:guest`;
  const limit = checkRateLimit({
    key: actorKey,
    limit: CHAT_REFUND_LIMIT,
    windowMs: CHAT_REFUND_WINDOW_MS,
  });
  if (!limit.allowed) throw new ChatRateLimitedError(limit.retryAfterSec);

  // AC-C15: el ítem debe pertenecer al pedido de la conversación (sin filtrar).
  const item = await findItemForChat(db, input.orderItemId);
  if (!item || item.orderId !== conversation.orderId) {
    throw new BusinessError(REFUND_ITEM_NOT_IN_ORDER);
  }

  // AC-C14(a)(b): WhatsApp solo para invitados y con forma E.164.
  const guestWhatsapp = normalizeGuestWhatsapp(
    input.guestWhatsapp,
    conversation.userId,
  );

  const result = await input.port.requestRefund({
    conversationId: conversation.id,
    orderId: conversation.orderId,
    orderItemId: item.id,
    reason: note.note,
    requestedByUserId: conversation.userId,
    guestWhatsapp,
  });
  if (result.kind === "rejected") throw new BusinessError(result.code);

  // AC-C13: ítem ya entregado ⇒ la decisión es SOLO del admin. El audit lleva
  // metadata, nunca contenido ni el contacto del invitado.
  if (item.fulfillmentStatus === "delivered") {
    await insertAudit(db, {
      actorType: "user",
      actorUserId: conversation.userId,
      action: "chat.refund.admin_required",
      entityType: "refund",
      entityId: result.refundId,
      after: { orderItemId: item.id },
      correlationId: input.correlationId ?? null,
    });
  }

  return { refundId: result.refundId, orderItemId: item.id, status: "requested" };
}

/** `null`/`undefined` ⇒ sin contacto. Cualquier valor inválido ⇒ 422. */
function normalizeGuestWhatsapp(
  value: unknown,
  conversationUserId: string | null,
): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string" || conversationUserId !== null) {
    throw new BusinessError(VALIDATION_FAILED);
  }
  const trimmed = value.trim();
  if (!E164_RE.test(trimmed)) throw new BusinessError(VALIDATION_FAILED);
  return trimmed;
}
