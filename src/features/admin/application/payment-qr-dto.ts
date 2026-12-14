import "server-only";
import type { QrVersionRow, QrVersionStatus } from "../data/payment-config-repository";

export type PaymentQrVersionDTO = {
  id: string;
  methodCode: string;
  version: number;
  status: QrVersionStatus;
  publicId: string;
  format: string;
  width: number;
  height: number;
  bytes: number;
  sha256Hex: string;
  createdAt: string;
  publishedAt: string | null;
  archivedAt: string | null;
  createdBy: string;
  publishedBy: string | null;
};

export function toPaymentQrVersionDTO(row: QrVersionRow): PaymentQrVersionDTO {
  return {
    id: row.id,
    methodCode: row.methodCode,
    version: row.version,
    status: row.status,
    publicId: row.publicId,
    format: row.format,
    width: row.width,
    height: row.height,
    bytes: row.bytes,
    sha256Hex: row.sha256Hex,
    createdAt: row.createdAt,
    publishedAt: row.publishedAt,
    archivedAt: row.archivedAt,
    createdBy: row.createdBy,
    publishedBy: row.publishedBy,
  };
}
