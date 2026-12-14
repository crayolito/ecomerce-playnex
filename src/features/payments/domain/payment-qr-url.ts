import {
  PAYMENT_QR_ALLOWED_FORMATS,
  type PaymentQrFormat,
} from "./qr-image-validation";

/**
 * URL determinística de imagen de QR estático (AC-PC-19/29). Solo host fijo de
 * Cloudinary + `cloudName` validado + `public_id` ya validado + versión y
 * formato allowlist. Nunca acepta URL arbitraria del cliente.
 */
const CLOUD_NAME_RE = /^[A-Za-z0-9_-]{1,80}$/;
const PUBLIC_ID_SAFE_RE = /^[A-Za-z0-9][A-Za-z0-9._/-]*$/;

export type BuildPaymentQrImageUrlInput = {
  cloudName: string;
  version: number;
  publicId: string;
  format: PaymentQrFormat | string;
};

export function isValidCloudinaryCloudName(value: unknown): value is string {
  return typeof value === "string" && CLOUD_NAME_RE.test(value);
}

function isValidPublicIdPath(value: unknown): value is string {
  if (typeof value !== "string" || value.length === 0 || value.length > 512) return false;
  if (value.startsWith("/") || value.endsWith("/")) return false;
  if (value.includes("..") || value.includes("//") || value.includes("\\")) return false;
  if (!PUBLIC_ID_SAFE_RE.test(value)) return false;
  return true;
}

export function buildPaymentQrImageUrl(
  input: BuildPaymentQrImageUrlInput,
): string | null {
  if (!isValidCloudinaryCloudName(input.cloudName)) return null;
  if (!Number.isInteger(input.version) || input.version < 1) return null;
  if (!isValidPublicIdPath(input.publicId)) return null;
  const format = typeof input.format === "string" ? input.format.toLowerCase() : "";
  if (!(PAYMENT_QR_ALLOWED_FORMATS as readonly string[]).includes(format)) return null;
  return `https://res.cloudinary.com/${input.cloudName}/image/upload/f_auto,q_auto/v${input.version}/${input.publicId}.${format}`;
}
