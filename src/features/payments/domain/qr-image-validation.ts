import { createHash } from "node:crypto";
import { PAYMENT_QR_INVALID } from "../../../lib/errors/codes";

/**
 * Validación pura de imagen de QR de pago (AC-PC-16/AC-PC-30, Enmienda 2).
 * Solo `jpg`/`jpeg`/`png`; sin I/O ni red.
 */
export const PAYMENT_QR_ALLOWED_FORMATS = ["jpg", "jpeg", "png"] as const;
export type PaymentQrFormat = (typeof PAYMENT_QR_ALLOWED_FORMATS)[number];

export const PAYMENT_QR_MAX_BYTES = 5_242_880;
export const PAYMENT_QR_MIN_DIMENSION = 256;
export const PAYMENT_QR_MAX_DIMENSION = 4_096;
export const PAYMENT_QR_MAX_PIXELS = 16_777_216;

const SHA256_HEX_RE = /^[0-9a-f]{64}$/i;
const PUBLIC_ID_CHARS_RE = /^[A-Za-z0-9][A-Za-z0-9._/-]*$/;
const FOLDER_RE = /^[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*$/;

export type PaymentQrInvalidReason =
  | "format"
  | "bytes"
  | "width"
  | "height"
  | "pixels"
  | "public_id"
  | "sha256"
  | "signature"
  | "hash_mismatch"
  | "too_large";

export type PaymentQrValidationResult =
  | { ok: true }
  | { ok: false; code: typeof PAYMENT_QR_INVALID; reason: PaymentQrInvalidReason };

export type PaymentQrMetadataInput = {
  publicId: unknown;
  format: unknown;
  width: unknown;
  height: unknown;
  bytes: unknown;
  sha256: unknown;
};

function invalid(reason: PaymentQrInvalidReason): PaymentQrValidationResult {
  return { ok: false, code: PAYMENT_QR_INVALID, reason };
}

export function normalizeUploadFolder(uploadFolder: string): string | null {
  const trimmed = uploadFolder.trim().replace(/^\/+|\/+$/g, "");
  if (!trimmed || !FOLDER_RE.test(trimmed)) return null;
  return trimmed;
}

export function isValidPaymentPublicId(
  publicId: unknown,
  uploadFolder: string,
): publicId is string {
  if (typeof publicId !== "string") return false;
  if (publicId.length === 0 || publicId.length > 512) return false;
  if (publicId.startsWith("/") || publicId.endsWith("/")) return false;
  if (publicId.includes("..") || publicId.includes("\\")) return false;
  if (!PUBLIC_ID_CHARS_RE.test(publicId)) return false;
  if (publicId.includes("//")) return false;
  const folder = normalizeUploadFolder(uploadFolder);
  if (!folder) return false;
  const prefix = `${folder}/payments/`;
  return publicId.startsWith(prefix) && publicId.length > prefix.length;
}

export function isValidPaymentQrFormat(format: unknown): format is PaymentQrFormat {
  return (
    typeof format === "string" &&
    (PAYMENT_QR_ALLOWED_FORMATS as readonly string[]).includes(format)
  );
}

export function validatePaymentQrMetadata(
  input: PaymentQrMetadataInput,
  opts: { uploadFolder: string },
): PaymentQrValidationResult {
  if (!isValidPaymentQrFormat(input.format)) return invalid("format");

  if (
    typeof input.bytes !== "number" ||
    !Number.isInteger(input.bytes) ||
    input.bytes <= 0 ||
    input.bytes > PAYMENT_QR_MAX_BYTES
  ) {
    return invalid("bytes");
  }

  if (
    typeof input.width !== "number" ||
    !Number.isInteger(input.width) ||
    input.width < PAYMENT_QR_MIN_DIMENSION ||
    input.width > PAYMENT_QR_MAX_DIMENSION
  ) {
    return invalid("width");
  }

  if (
    typeof input.height !== "number" ||
    !Number.isInteger(input.height) ||
    input.height < PAYMENT_QR_MIN_DIMENSION ||
    input.height > PAYMENT_QR_MAX_DIMENSION
  ) {
    return invalid("height");
  }

  if (input.width * input.height > PAYMENT_QR_MAX_PIXELS) {
    return invalid("pixels");
  }

  if (!isValidPaymentPublicId(input.publicId, opts.uploadFolder)) {
    return invalid("public_id");
  }

  if (typeof input.sha256 !== "string" || !SHA256_HEX_RE.test(input.sha256)) {
    return invalid("sha256");
  }

  return { ok: true };
}

export const PNG_SIGNATURE: readonly number[] = [
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
];
export const JPEG_SIGNATURE: readonly number[] = [0xff, 0xd8, 0xff];

function matchesSignature(bytes: Uint8Array, signature: readonly number[]): boolean {
  if (bytes.length < signature.length) return false;
  for (let i = 0; i < signature.length; i += 1) {
    if (bytes[i] !== signature[i]) return false;
  }
  return true;
}

export function detectPaymentQrSignature(bytes: Uint8Array): "png" | "jpeg" | null {
  if (matchesSignature(bytes, PNG_SIGNATURE)) return "png";
  if (matchesSignature(bytes, JPEG_SIGNATURE)) return "jpeg";
  return null;
}

export type ImageDimensions = { width: number; height: number };

export function parsePngDimensions(bytes: Uint8Array): ImageDimensions | null {
  if (!matchesSignature(bytes, PNG_SIGNATURE)) return null;
  // Firma (8) + longitud IHDR (4) + tipo "IHDR" (4) + ancho (4) + alto (4).
  if (bytes.length < 24) return null;
  if (
    bytes[12] !== 0x49 ||
    bytes[13] !== 0x48 ||
    bytes[14] !== 0x44 ||
    bytes[15] !== 0x52
  ) {
    return null;
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const width = view.getUint32(16, false);
  const height = view.getUint32(20, false);
  if (width === 0 || height === 0) return null;
  return { width, height };
}

const JPEG_SOF_MARKERS = new Set([
  0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf,
]);

export function parseJpegDimensions(bytes: Uint8Array): ImageDimensions | null {
  if (!matchesSignature(bytes, JPEG_SIGNATURE)) return null;
  let offset = 2;
  while (offset + 1 < bytes.length) {
    if (bytes[offset] !== 0xff) return null;
    while (offset < bytes.length && bytes[offset] === 0xff) offset += 1;
    if (offset >= bytes.length) return null;
    const marker = bytes[offset];
    offset += 1;
    if (marker === undefined) return null;
    if (marker === 0xd8 || marker === 0xd9 || marker === 0x01) continue;
    if (marker >= 0xd0 && marker <= 0xd7) continue;
    if (offset + 2 > bytes.length) return null;
    const length = (bytes[offset]! << 8) | bytes[offset + 1]!;
    if (length < 2 || offset + length > bytes.length) return null;
    if (JPEG_SOF_MARKERS.has(marker)) {
      if (length < 7) return null;
      const height = (bytes[offset + 3]! << 8) | bytes[offset + 4]!;
      const width = (bytes[offset + 5]! << 8) | bytes[offset + 6]!;
      if (width === 0 || height === 0) return null;
      return { width, height };
    }
    if (marker === 0xda) return null; // SOS antes de un SOF.
    offset += length;
  }
  return null;
}

export function sha256Hex(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

export type VerifyQrBytesResult =
  | {
      ok: true;
      format: "png" | "jpeg";
      sha256: string;
      dimensions: ImageDimensions | null;
    }
  | { ok: false; code: typeof PAYMENT_QR_INVALID; reason: PaymentQrInvalidReason };

/**
 * Verificación de bytes para publicar/rollback (AC-PC-30): firma PNG/JPEG y
 * sha256 declarado. No conoce URLs ni hace red.
 */
export function verifyQrBytes(
  bytes: Uint8Array,
  opts: { expectedSha256: string },
): VerifyQrBytesResult {
  if (bytes.length === 0) return { ok: false, code: PAYMENT_QR_INVALID, reason: "bytes" };
  if (bytes.length > PAYMENT_QR_MAX_BYTES) {
    return { ok: false, code: PAYMENT_QR_INVALID, reason: "too_large" };
  }
  const format = detectPaymentQrSignature(bytes);
  if (!format) return { ok: false, code: PAYMENT_QR_INVALID, reason: "signature" };

  if (!SHA256_HEX_RE.test(opts.expectedSha256)) {
    return { ok: false, code: PAYMENT_QR_INVALID, reason: "sha256" };
  }
  const computed = sha256Hex(bytes);
  if (computed !== opts.expectedSha256.toLowerCase()) {
    return { ok: false, code: PAYMENT_QR_INVALID, reason: "hash_mismatch" };
  }
  return {
    ok: true,
    format,
    sha256: computed,
    dimensions:
      format === "png" ? parsePngDimensions(bytes) : parseJpegDimensions(bytes),
  };
}
