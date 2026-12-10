/**
 * Clasificación de respuestas HTTP de un proveedor (AC-V1…AC-V4, INV-10).
 * Puro: sin `fetch`, sin BD, sin `next/*`. La comparten todos los adapters.
 *
 * Regla del contrato: un `400` es negocio uniforme (su texto nunca se propaga) y
 * NO se reintenta; sólo `429`, `5xx` y timeout se reintentan.
 */

export type ProviderFailureKind =
  | "business"
  | "rate_limited"
  | "transient"
  | "timeout"
  | "config";

export type ProviderFailure = {
  ok: false;
  kind: ProviderFailureKind;
  /** HTTP status; `null` sólo en timeout. */
  status: number | null;
  /** `detail` del proveedor; se registra redactado, nunca llega al cliente. */
  detail: string | null;
  /** Sólo `rate_limited`: milisegundos pedidos por `Retry-After`. */
  retryAfterMs: number | null;
};

export type ProviderSuccess<T> = { ok: true; status: number; body: T };
export type ProviderCall<T> = ProviderSuccess<T> | ProviderFailure;

const RETRYABLE: readonly ProviderFailureKind[] = [
  "rate_limited",
  "transient",
  "timeout",
];

export function isRetryable(failure: ProviderFailure): boolean {
  return RETRYABLE.includes(failure.kind);
}

/** `null` = 2xx; si no, el fallo clasificado. */
export function classifyStatus(
  status: number,
  options: { detail?: string | null; retryAfterMs?: number | null } = {},
): ProviderFailure | null {
  if (status >= 200 && status < 300) return null;
  if (status === 401 || status === 403) {
    return { ok: false, kind: "config", status, detail: null, retryAfterMs: null };
  }
  if (status === 429) {
    return {
      ok: false,
      kind: "rate_limited",
      status,
      detail: null,
      retryAfterMs: options.retryAfterMs ?? null,
    };
  }
  if (status >= 500) {
    return { ok: false, kind: "transient", status, detail: null, retryAfterMs: null };
  }
  return {
    ok: false,
    kind: "business",
    status,
    detail: options.detail ?? null,
    retryAfterMs: null,
  };
}

export function timeoutFailure(): ProviderFailure {
  return { ok: false, kind: "timeout", status: null, detail: null, retryAfterMs: null };
}

/** `Retry-After` (segundos o fecha HTTP) → ms; `null` si no es interpretable. */
export function parseRetryAfterMs(raw: string | null, nowMs: number): number | null {
  if (!raw) return null;
  // `Number` ya recorta espacios; un decimal no negativo es la forma en segundos.
  const seconds = Number(raw);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.round(seconds * 1000);
  }
  const at = Date.parse(raw);
  if (Number.isNaN(at)) return null;
  return Math.max(0, at - nowMs);
}

/**
 * Texto para `provider_requests.error`. Sólo tipo y status: el `detail` del
 * proveedor puede traer PII y nunca se persiste (INV-10/INV-11).
 */
export function describeFailure(failure: ProviderFailure): string {
  return failure.status === null
    ? failure.kind
    : `${failure.kind}:${failure.status}`;
}

export const BACKOFF_BASE_MS = 250;
export const BACKOFF_MAX_ATTEMPTS = 3;
export const BACKOFF_JITTER_RATIO = 0.2;

/**
 * 250 ms → 1 s → 4 s con jitter ±20 %. `random` inyectable para tests deterministas.
 */
export function backoffDelayMs(
  attempt: number,
  random: () => number = Math.random,
): number {
  const base = BACKOFF_BASE_MS * 4 ** Math.max(0, attempt - 1);
  const jitter = 1 + (random() * 2 - 1) * BACKOFF_JITTER_RATIO;
  return Math.round(base * jitter);
}
