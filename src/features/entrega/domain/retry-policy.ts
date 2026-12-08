import type { FailureReason } from "./types";

/**
 * Allowlist CERRADA de código reintentables (AC-E16).
 * Los permanentes no se reintentan: su ruta es liberar stock o la decisión de reembolso.
 */
export const RETRYABLE_FAILURE_REASONS: ReadonlySet<string> = new Set([
  "OWN_STOCK_UNIT_COUNT_MISMATCH",
  "OWN_STOCK_PAYLOAD_INVALID",
  "PROVIDER_PORT_UNAVAILABLE",
  "PROVIDER_FULFILLMENT_FAILED",
]);

export const PERMANENT_FAILURE_REASONS: ReadonlySet<string> = new Set([
  "UNKNOWN_FULFILLMENT_TYPE",
  "PROVIDER_VARIANT_MISSING",
]);

export function isRetryableFailureReason(
  reason: FailureReason | string | null | undefined,
): boolean {
  return typeof reason === "string" && RETRYABLE_FAILURE_REASONS.has(reason);
}
