import { createHmac, timingSafeEqual } from "node:crypto";

/** Tolerancia de reloj para el timestamp del webhook (segundos). */
export const WEBHOOK_TIMESTAMP_TOLERANCE_SECONDS = 300;

export type ParsedSignatureHeader =
  | { ok: true; algorithm: "sha256"; hex: string }
  | { ok: false };

export function parseSignatureHeader(header: string | null): ParsedSignatureHeader {
  if (!header) return { ok: false };
  const trimmed = header.trim();
  const match = /^sha256=([0-9a-fA-F]{64})$/.exec(trimmed);
  if (!match) return { ok: false };
  return { ok: true, algorithm: "sha256", hex: match[1]!.toLowerCase() };
}

/** Firma de webhook: HMAC-SHA256(secret, `${timestamp}.${rawBody}`). */
export function computeTimestampedWebhookSignature(
  secret: string,
  timestamp: string,
  rawBody: string,
): string {
  const digest = createHmac("sha256", secret)
    .update(`${timestamp}.${rawBody}`, "utf8")
    .digest("hex");
  return `sha256=${digest}`;
}

export function verifyTimestampedWebhookSignature(input: {
  rawBody: string;
  secret: string;
  signatureHeader: string | null;
  timestampHeader: string | null;
  nowMs?: number;
  toleranceSeconds?: number;
}): { ok: true } | { ok: false; reason: string } {
  const parsed = parseSignatureHeader(input.signatureHeader);
  if (!parsed.ok) return { ok: false, reason: "signature_malformed" };

  const timestampRaw = (input.timestampHeader ?? "").trim();
  if (!/^\d{1,12}$/.test(timestampRaw)) {
    return { ok: false, reason: "timestamp_missing" };
  }
  const timestampSeconds = Number(timestampRaw);
  const nowSeconds = Math.floor((input.nowMs ?? Date.now()) / 1000);
  const tolerance = input.toleranceSeconds ?? WEBHOOK_TIMESTAMP_TOLERANCE_SECONDS;
  if (Math.abs(nowSeconds - timestampSeconds) > tolerance) {
    return { ok: false, reason: "timestamp_out_of_window" };
  }

  const expected = createHmac("sha256", input.secret)
    .update(`${timestampRaw}.${input.rawBody}`, "utf8")
    .digest();
  const received = Buffer.from(parsed.hex, "hex");
  if (expected.length !== received.length || !timingSafeEqual(expected, received)) {
    return { ok: false, reason: "signature_mismatch" };
  }
  return { ok: true };
}
