import { maskEmail } from "../../../lib/pii/mask-email";
import type { ConversationWithRefundRow } from "../data/conversations";
import type { ChatAdminRequestDTO, ChatRefundDTO, ChatRequestDTO } from "../domain/types";

function emailForAdmin(email: string | null, anonymized: boolean): string | null {
  if (!email) return null;
  return anonymized ? maskEmail(email) : email;
}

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
    clientEmail: emailForAdmin(row.clientEmail, row.clientAnonymized),
    clientAnonymized: row.clientAnonymized,
    closedByType: row.closedByType,
    closedByEmail: emailForAdmin(row.closedByEmail, row.closedByAnonymized),
    closedByAnonymized: row.closedByAnonymized,
    orderCode: row.orderCode,
    requestedAt: row.createdAt.toISOString(),
  };
}
