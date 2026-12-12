import type { ConversationWithRefundRow } from "../data/conversations";
import type { ChatAdminRequestDTO, ChatRefundDTO, ChatRequestDTO } from "../domain/types";

function toRefund(row: ConversationWithRefundRow): ChatRefundDTO | null {
  if (!row.refundId || !row.refundStatus || !row.refundAmountBob || !row.refundDestination) {
    return null;
  }
  return {
    id: row.refundId,
    status: row.refundStatus,
    amountBob: row.refundAmountBob,
    destination: row.refundDestination,
    processedAt: row.refundProcessedAt ? row.refundProcessedAt.toISOString() : null,
  };
}

/** DTO de cliente (allowlist §9): nunca `guest_email`, WhatsApp, hash ni IDs internos de pedido. */
export function toChatRequestDTO(row: ConversationWithRefundRow): ChatRequestDTO {
  return {
    id: row.id,
    topic: row.topic,
    status: row.status,
    note: row.note,
    createdAt: row.createdAt.toISOString(),
    closedAt: row.closedAt ? row.closedAt.toISOString() : null,
    refund: toRefund(row),
  };
}

/** DTO admin: agrega pedido/cliente/ítem, sin tokens ni hashes. */
export function toChatAdminRequestDTO(row: ConversationWithRefundRow): ChatAdminRequestDTO {
  return {
    ...toChatRequestDTO(row),
    clientEmail: row.clientEmail,
    closedByType: row.closedByType,
    closedByEmail: row.closedByEmail,
    orderCode: row.orderCode,
    orderItemId: row.orderItemId,
    requestedAt: row.createdAt.toISOString(),
  };
}
