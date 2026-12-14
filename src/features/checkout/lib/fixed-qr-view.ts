import {
  buildPaymentQrImageUrl,
  isValidCloudinaryCloudName,
} from "../../payments/domain/payment-qr-url";
import type { FixedQrView } from "./contract";

const SHA256_HEX_RE = /^[0-9a-f]{64}$/;
const ALLOWED_FORMATS = new Set(["jpg", "jpeg", "png"]);

type EnvLike = Record<string, string | undefined>;

/**
 * Deriva la vista pública del QR fijo a partir del snapshot guardado en
 * `payments.raw_confirmation` (U7/AC-PC-19/29/30). Nunca devuelve el snapshot
 * crudo ni acepta URLs arbitrarias: la URL se arma con host fijo de Cloudinary.
 */
export function fixedQrViewFromSnapshot(
  rawConfirmation: unknown,
  env: EnvLike = process.env,
): FixedQrView | null {
  if (
    typeof rawConfirmation !== "object" ||
    rawConfirmation === null ||
    Array.isArray(rawConfirmation)
  ) {
    return null;
  }
  const record = rawConfirmation as Record<string, unknown>;
  if (record.mode !== "fixed_qr") return null;

  const version = record.version;
  const publicId = record.publicId;
  const format = record.format;
  const sha256 = record.sha256;
  if (typeof version !== "number" || !Number.isInteger(version) || version < 1) {
    return null;
  }
  if (typeof publicId !== "string" || publicId.length === 0) return null;
  if (typeof format !== "string") return null;
  const normalizedFormat = format.toLowerCase();
  if (!ALLOWED_FORMATS.has(normalizedFormat)) return null;
  if (typeof sha256 !== "string" || !SHA256_HEX_RE.test(sha256.toLowerCase())) {
    return null;
  }

  const cloudName = env.CLOUDINARY_CLOUD_NAME;
  if (!isValidCloudinaryCloudName(cloudName)) return null;
  const src = buildPaymentQrImageUrl({
    cloudName,
    version,
    publicId,
    format: normalizedFormat,
  });
  if (!src) return null;

  return {
    version,
    publicId,
    format: normalizedFormat,
    sha256: sha256.toLowerCase(),
    src,
  };
}
