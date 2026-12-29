import { maskEmail } from "../../../lib/pii/mask-email";
import { buildCoverUrl } from "../../category-listing/lib/cover-url";
import type { ConversationWithRefundRow } from "../data/conversations";
import type { MessageRow } from "../data/messages";
import { closePolicy } from "../domain/close-policy";
import type {
  ChatAdminRequestDTO,
  ChatMessageDTO,
  ChatRefundDTO,
  ChatRequestDTO,
} from "../domain/types";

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
    amountUsd: row.refundAmountUsd ?? null,
    destination: row.refundDestination,
    processedAt: row.refundProcessedAt ? row.refundProcessedAt.toISOString() : null,
  };
}

/** DTO de cliente (allowlist §9): nunca `guest_email`, WhatsApp, hash ni IDs internos de pedido. */
export function toChatRequestDTO(
  row: ConversationWithRefundRow,
  isAdmin = false,
): ChatRequestDTO {
  const close = closePolicy({ topic: row.topic, status: row.status, isAdmin });
  return {
    id: row.id,
    topic: row.topic,
    status: row.status,
    note: row.note,
    createdAt: row.createdAt.toISOString(),
    closedAt: row.closedAt ? row.closedAt.toISOString() : null,
    lastMessageAt: row.lastMessageAt ? row.lastMessageAt.toISOString() : null,
    canClose: close.canClose,
    closeBlockedReason: close.blockedReason,
    refund: toRefund(row),
  };
}

/** DTO admin: agrega pedido/cliente/ítem, sin tokens ni hashes. */
export function toChatAdminRequestDTO(row: ConversationWithRefundRow): ChatAdminRequestDTO {
  return {
    ...toChatRequestDTO(row, true),
    clientEmail: emailForAdmin(row.clientEmail, row.clientAnonymized),
    clientAnonymized: row.clientAnonymized,
    closedByType: row.closedByType,
    closedByEmail: emailForAdmin(row.closedByEmail, row.closedByAnonymized),
    closedByAnonymized: row.closedByAnonymized,
    orderCode: row.orderCode,
    requestedAt: row.createdAt.toISOString(),
  };
}

export function toMessageDTO(
  row: MessageRow,
  options: { isAdmin: boolean; editable?: boolean; cloudName?: string | undefined },
): ChatMessageDTO {
  const cloudName = options.cloudName ?? process.env.CLOUDINARY_CLOUD_NAME;
  const imageSrc =
    row.kind === "image" && row.imagePublicId
      ? buildCoverUrl(cloudName, row.imagePublicId, row.imageVersion)
      : null;
  return {
    id: row.id,
    kind: row.kind,
    senderType: row.senderType,
    body: row.body,
    createdAt: row.createdAt.toISOString(),
    editedAt: row.editedAt ? row.editedAt.toISOString() : null,
    readAt: row.readAt ? row.readAt.toISOString() : null,
    imageSrc,
    imageWidth: row.kind === "image" ? row.imageWidth : null,
    imageHeight: row.kind === "image" ? row.imageHeight : null,
    imageFormat: row.kind === "image" ? row.imageFormat : null,
    orderItemId: row.kind === "delivery" ? row.orderItemId : null,
    deliveryFields: options.isAdmin && row.kind === "delivery" ? row.deliveryFields : null,
    editable: options.editable === true,
  };
}
