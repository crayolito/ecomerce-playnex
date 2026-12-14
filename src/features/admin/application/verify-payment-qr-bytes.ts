import "server-only";
import {
  IMAGE_UPLOAD_NOT_CONFIGURED,
  PAYMENT_QR_INVALID,
} from "../../../lib/errors/codes";
import { readCloudinaryUploadConfig } from "../../../lib/cloudinary/sign-upload";
import {
  isValidPaymentPublicId,
  isValidPaymentQrFormat,
  verifyQrBytes,
  PAYMENT_QR_MAX_BYTES,
  type PaymentQrInvalidReason,
} from "../../payments/domain/qr-image-validation";

/**
 * Verificación de bytes del QR al publicar/rollback (AC-PC-30, E3).
 * Descarga acotada solo desde `https://res.cloudinary.com` con URL derivada de
 * `public_id` validado, sin redirecciones, timeout ≤5 s y tope ≤5 MB.
 * Nunca se llama desde checkout/render público.
 */
export const PAYMENT_QR_VERIFY_TIMEOUT_MS = 5_000;
export const PAYMENT_QR_VERIFY_MAX_BYTES = PAYMENT_QR_MAX_BYTES;

export type PaymentQrVerifyFailureReason =
  | PaymentQrInvalidReason
  | "config"
  | "network"
  | "timeout"
  | "redirect"
  | "http_status";

export type VerifyPaymentQrBytesResult =
  | { ok: true; format: "png" | "jpeg"; sha256: string }
  | {
      ok: false;
      code: typeof PAYMENT_QR_INVALID | typeof IMAGE_UPLOAD_NOT_CONFIGURED;
      reason: PaymentQrVerifyFailureReason;
    };

type MinimalResponse = {
  status?: number;
  ok?: boolean;
  type?: string;
  redirected?: boolean;
  headers?: { get(name: string): string | null };
  body?: { getReader?: () => ReadableStreamDefaultReader<Uint8Array> } | null;
  arrayBuffer?: () => Promise<ArrayBuffer>;
};

export type VerifyPaymentQrFetch = (
  url: string,
  init: { method: "GET"; redirect: "error"; signal: AbortSignal },
) => Promise<MinimalResponse>;

export type VerifyPaymentQrBytesInput = {
  publicId: string;
  expectedSha256: string;
  format?: string;
};

export type VerifyPaymentQrBytesDeps = {
  env?: Record<string, string | undefined>;
  fetchImpl?: VerifyPaymentQrFetch;
  timeoutMs?: number;
  maxBytes?: number;
};

const CLOUD_NAME_RE = /^[A-Za-z0-9_-]{1,80}$/;
const TIMEOUT = Symbol("payment-qr-verify-timeout");
const TOO_LARGE = Symbol("payment-qr-verify-too-large");

function fail(
  reason: PaymentQrVerifyFailureReason,
  code: typeof PAYMENT_QR_INVALID | typeof IMAGE_UPLOAD_NOT_CONFIGURED = PAYMENT_QR_INVALID,
): VerifyPaymentQrBytesResult {
  return { ok: false, code, reason };
}

export function buildPaymentQrVerificationUrl(input: {
  cloudName: string;
  publicId: string;
  format: string;
}): string | null {
  if (!CLOUD_NAME_RE.test(input.cloudName)) return null;
  if (!isValidPaymentQrFormat(input.format)) return null;
  if (!input.publicId || !/^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(input.publicId)) {
    return null;
  }
  if (input.publicId.startsWith("/") || input.publicId.includes("..") || input.publicId.includes("//")) {
    return null;
  }
  const url = new URL(
    `https://res.cloudinary.com/${input.cloudName}/image/upload/${input.publicId}.${input.format.toLowerCase()}`,
  );
  if (url.protocol !== "https:" || url.hostname !== "res.cloudinary.com") return null;
  return url.toString();
}

async function readBoundedBytes(
  response: MinimalResponse,
  maxBytes: number,
  timeoutPromise: Promise<never>,
): Promise<Uint8Array | typeof TOO_LARGE> {
  const contentLength = response.headers?.get("content-length");
  if (contentLength !== null && contentLength !== undefined) {
    const parsed = Number(contentLength);
    if (Number.isFinite(parsed) && parsed > maxBytes) return TOO_LARGE;
  }
  const reader = response.body?.getReader?.();
  if (!reader) {
    if (typeof response.arrayBuffer !== "function") {
      throw new Error("response body unavailable");
    }
    const buffer = await Promise.race([response.arrayBuffer(), timeoutPromise]);
    if (buffer.byteLength > maxBytes) return TOO_LARGE;
    return new Uint8Array(buffer);
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await Promise.race([reader.read(), timeoutPromise]);
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > maxBytes) {
          try {
            await reader.cancel();
          } catch {
            /* stream ya cerrado */
          }
          return TOO_LARGE;
        }
        chunks.push(value);
      }
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {
      /* lock ya liberado */
    }
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

export async function verifyPaymentQrBytes(
  input: VerifyPaymentQrBytesInput,
  deps: VerifyPaymentQrBytesDeps = {},
): Promise<VerifyPaymentQrBytesResult> {
  const env = deps.env ?? process.env;
  const config = readCloudinaryUploadConfig(env);
  if (!config || !CLOUD_NAME_RE.test(config.cloudName)) {
    return fail("config", IMAGE_UPLOAD_NOT_CONFIGURED);
  }
  if (typeof input.expectedSha256 !== "string" || !/^[0-9a-f]{64}$/i.test(input.expectedSha256)) {
    return fail("sha256");
  }
  if (!isValidPaymentPublicId(input.publicId, config.uploadFolder)) {
    return fail("public_id");
  }
  const rowFormat = input.format ?? "png";
  if (input.format !== undefined && !isValidPaymentQrFormat(input.format)) {
    return fail("format");
  }
  const url = buildPaymentQrVerificationUrl({
    cloudName: config.cloudName,
    publicId: input.publicId,
    format: rowFormat,
  });
  if (!url) return fail("public_id");

  const fetchImpl =
    deps.fetchImpl ??
    (typeof globalThis.fetch === "function"
      ? (globalThis.fetch.bind(globalThis) as unknown as VerifyPaymentQrFetch)
      : null);
  if (!fetchImpl) return fail("network");

  const timeoutMs = Math.max(1, Math.min(deps.timeoutMs ?? PAYMENT_QR_VERIFY_TIMEOUT_MS, 5_000));
  const maxBytes = Math.min(deps.maxBytes ?? PAYMENT_QR_VERIFY_MAX_BYTES, PAYMENT_QR_VERIFY_MAX_BYTES);
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | null = null;
  let timedOut = false;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
      reject(TIMEOUT);
    }, timeoutMs);
  });
  // Evita rechazo no manejado si el timeout dispara después de terminar.
  timeoutPromise.catch(() => undefined);

  try {
    const response = await Promise.race([
      fetchImpl(url, { method: "GET", redirect: "error", signal: controller.signal }),
      timeoutPromise,
    ]);
    if (
      response.type === "opaqueredirect" ||
      response.redirected === true ||
      (typeof response.status === "number" && response.status >= 300 && response.status < 400)
    ) {
      return fail("redirect");
    }
    if (response.ok === false || (typeof response.status === "number" && response.status !== 200)) {
      return fail("http_status");
    }
    const bytes = await readBoundedBytes(response, maxBytes, timeoutPromise);
    if (bytes === TOO_LARGE) return fail("too_large");
    const verified = verifyQrBytes(bytes, { expectedSha256: input.expectedSha256 });
    if (!verified.ok) return fail(verified.reason);
    return { ok: true, format: verified.format, sha256: verified.sha256 };
  } catch (error) {
    if (error === TIMEOUT || timedOut) return fail("timeout");
    if (error === TOO_LARGE) return fail("too_large");
    return fail("network");
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}
