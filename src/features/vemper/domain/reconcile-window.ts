/**
 * Ventana de idempotencia del proveedor (A-3, AC-V39…AC-V43, INV-15).
 * Puro y con reloj inyectable (segundo eje → Tiempo: cero `Date.now()` acá).
 *
 * Decisión del adapter antes de tocar la red:
 * - sin ventana conocida o primer intento → crear con la clave del intent;
 * - dentro de la ventana → reintentar con la MISMA clave lógica (el proveedor
 *   deduplica mientras la ventana vive; AC-V40 prohíbe reusar una vencida);
 * - ventana vencida (o fecha ilegible) → RECONCILIAR primero: una línea
 *   existente se adopta y nunca se crea una segunda.
 */

export type FulfillmentAction = "create" | "retry_with_intent_key" | "reconcile_first";

/** Margen para un intento pegado al borde: se trata como vencido. */
export const IDEMPOTENCY_SKEW_MS = 5_000;

export function decideFulfillmentAction(input: {
  windowSeconds: number | null | undefined;
  previousAttemptAt: string | null | undefined;
  nowMs: number;
}): FulfillmentAction {
  const { windowSeconds, previousAttemptAt, nowMs } = input;
  if (windowSeconds === null || windowSeconds === undefined) return "create";
  if (!Number.isFinite(windowSeconds) || windowSeconds <= 0) return "create";
  if (!previousAttemptAt) return "create";

  const previousMs = Date.parse(previousAttemptAt);
  // Fecha ilegible: no se puede descartar que la ventana haya vencido → reconciliar.
  if (Number.isNaN(previousMs)) return "reconcile_first";

  const elapsed = nowMs - previousMs;
  if (elapsed < 0) return "reconcile_first"; // reloj invertido: nunca crear a ciegas
  const effective = windowSeconds * 1000 - IDEMPOTENCY_SKEW_MS;
  return elapsed >= effective ? "reconcile_first" : "retry_with_intent_key";
}

/** Clave HTTP: la del intent dentro de la ventana; derivada del intento cuando se reconcilia. */
export function httpIdempotencyKey(intentKey: string, action: FulfillmentAction, nowMs: number): string {
  return action === "create" ? intentKey : `${intentKey}@${nowMs}`;
}

export const RETRY_BACKOFF_MINUTES = [1, 2, 5, 10, 30, 60, 120] as const;

/** 1 m → 2 m → 5 m → … → 120 m (tope); `retryCount` 0-based. */
export function nextRetryDelayMs(retryCount: number): number {
  const index = Math.min(Math.max(0, Math.trunc(retryCount)), RETRY_BACKOFF_MINUTES.length - 1);
  return RETRY_BACKOFF_MINUTES[index] * 60_000;
}

/** Agotamiento (7.2): recorrido completa la escala de backoff ⇒ encargo `failed`. */
export const UNKNOWN_MAX_INTENTS = RETRY_BACKOFF_MINUTES.length;

export function nextRetryAt(nowMs: number, retryCount: number, jitterRatio = 0, random = Math.random): Date {
  const base = nextRetryDelayMs(retryCount);
  const jitter = jitterRatio > 0 ? 1 + (random() * 2 - 1) * jitterRatio : 1;
  return new Date(nowMs + Math.round(base * jitter));
}

/** Tope de páginas del scan de reconciliación (cada página cuenta al rate limit). */
export const RECONCILE_MAX_PAGES = 10;

export function shouldKeepScanning(input: {
  page: number;
  itemCount: number;
  perPage: number;
  total: number | null;
}): boolean {
  if (input.page >= RECONCILE_MAX_PAGES) return false;
  if (input.itemCount === 0) return false;
  if (input.total !== null && input.page * input.perPage >= input.total) return false;
  return input.itemCount >= input.perPage;
}
