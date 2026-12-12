/**
 * Resiliencia de la cola de fulfillment (encargo del dev 2026-12-10).
 * Puro y con reloj inyectable, como `reconcile-window.ts`: cero `Date.now()`
 * acá, cero IO. El tick y la capa de datos consumen estas decisiones.
 *
 * Tres piezas:
 * 1. Circuit breaker POR PROVEEDOR: abre tras N fallos de red consecutivos
 *    (timeout/5xx/429), pausa la creación y sondea con UNA petición barata;
 *    la sonda exitosa lo cierra. El estado vive en `provider_accounts`
 *    (migración 0015) y sobrevive reinicios: es persistido, no en memoria.
 * 2. Edad máxima: una orden viva sin resolver después de
 *    `max_order_age_minutes` (24 h default) pasa a `requires_action` con
 *    alerta; deja de sondearse y queda en cola admin. Nunca se borra.
 * 3. Ritmo: `max_orders_per_minute` acota el lote que reclama el tick (el cron
 *    corre por minuto, así que el tope del lote ES el ritmo por minuto).
 */

/** Estados del breaker: cerrado (crea), abierto (espera sonda), a sondear. */
export type BreakerState = "closed" | "open_waiting_probe" | "probe_due";

export type BreakerView = {
  state: BreakerState;
  /** `true` sólo en `probe_due`: el tick debe mandar UNA petición de sonda. */
  shouldProbe: boolean;
  /** N de fallos consecutivos registrados (para el audit/redactado). */
  consecutiveFailures: number;
};

/**
 * Estado del breaker a partir de la fila persistida. Un breaker sin abrir
 * (contador bajo el umbral) está cerrado sin importar `openedAt` viejo.
 */
export function breakerView(input: {
  consecutiveFailures: number;
  failureThreshold: number;
  probeAt: string | null;
  nowMs: number;
}): BreakerView {
  const consecutive = Math.max(0, Math.trunc(input.consecutiveFailures));
  const threshold = Math.max(1, Math.trunc(input.failureThreshold));
  if (consecutive < threshold) {
    return { state: "closed", shouldProbe: false, consecutiveFailures: consecutive };
  }
  if (!input.probeAt) {
    return { state: "open_waiting_probe", shouldProbe: false, consecutiveFailures: consecutive };
  }
  const dueAt = Date.parse(input.probeAt);
  const due = !Number.isNaN(dueAt) && input.nowMs >= dueAt;
  return {
    state: due ? "probe_due" : "open_waiting_probe",
    shouldProbe: due,
    consecutiveFailures: consecutive,
  };
}

/**
 * Registro de un fallo de red del proveedor. Devuelve el patch para
 * `provider_accounts`: el contador crece; al alcanzar el umbral se abre y se
 * agenda la primera sonda. Los fallos de negocio (400) NO llegan acá: son
 * `failed` terminales, no indisponibilidad del proveedor.
 */
export function breakerOnFailure(input: {
  consecutiveFailures: number;
  failureThreshold: number;
  nowMs: number;
}): { consecutiveFailures: number; opened: boolean; nextProbeAt: string | null } {
  const consecutive = Math.max(0, Math.trunc(input.consecutiveFailures)) + 1;
  const threshold = Math.max(1, Math.trunc(input.failureThreshold));
  const opens = consecutive >= threshold;
  return {
    consecutiveFailures: consecutive,
    opened: opens,
    // La primera sonda sale tras la base; las siguientes duplican (onProbeFailure).
    nextProbeAt: opens ? new Date(input.nowMs + BREAKER_PROBE_BASE_MS).toISOString() : null,
  };
}

/** Sonda exitosa (o creación/sondeo normal exitoso): breaker cerrado, contador a cero. */
export function breakerOnSuccess(): { consecutiveFailures: number; probeAt: null; probeCount: number } {
  return { consecutiveFailures: 0, probeAt: null, probeCount: 0 };
}

export const BREAKER_PROBE_BASE_MS = 60_000;
export const BREAKER_PROBE_MAX_MS = 15 * 60_000;

/** Sonda 1 min → 2 min → 4 min → … → 15 min (tope). `probeCount` 0-based. */
export function nextProbeDelayMs(probeCount: number): number {
  const exponent = Math.min(Math.max(0, Math.trunc(probeCount)), 16);
  return Math.min(BREAKER_PROBE_BASE_MS * 2 ** exponent, BREAKER_PROBE_MAX_MS);
}

/** Sonda fallida: el breaker sigue abierto y la próxima sonda duplica el delay. */
export function breakerOnProbeFailure(input: {
  consecutiveFailures: number;
  probeCount: number;
  nowMs: number;
}): { consecutiveFailures: number; probeCount: number; nextProbeAt: string } {
  const probeCount = Math.max(0, Math.trunc(input.probeCount)) + 1;
  return {
    consecutiveFailures: Math.max(0, Math.trunc(input.consecutiveFailures)),
    probeCount,
    nextProbeAt: new Date(input.nowMs + nextProbeDelayMs(probeCount)).toISOString(),
  };
}

/**
 * Edad máxima: ¿esta orden viva ya superó `maxAgeMinutes` desde su último
 * intento real (`updated_at`)? Fecha ilegible ⇒ NO se corta (fail-open en la
 * edad: seguir sondeando es mejor que abandonar una orden pagada).
 */
export function isPastMaxAge(input: {
  updatedAt: string | null;
  maxAgeMinutes: number;
  nowMs: number;
}): boolean {
  if (!input.updatedAt) return false;
  const maxAgeMinutes = Math.max(1, Math.trunc(input.maxAgeMinutes));
  const updatedAt = Date.parse(input.updatedAt);
  if (Number.isNaN(updatedAt)) return false;
  return input.nowMs - updatedAt >= maxAgeMinutes * 60_000;
}

/**
 * Ritmo por minuto: lote efectivo del tick. `maxPerMinute` NULL = sin tope
 * adicional (el presupuesto sigue siendo el lote del tick).
 */
export function effectiveBatch(input: { requested: number; maxPerMinute: number | null }): number {
  const requested = Math.max(1, Math.trunc(input.requested));
  if (input.maxPerMinute === null || !Number.isFinite(input.maxPerMinute)) return requested;
  const maxPerMinute = Math.max(1, Math.trunc(input.maxPerMinute));
  return Math.min(requested, maxPerMinute);
}

/**
 * Jitter del backoff de negocio (±20 % sobre 1→120 min). Es la razón que los
 * call sites de `nextRetryAt` deben pasar: el jitter persistido en
 * `next_retry_at` evita que N órdenes de una ráfaga reintenten sincronizadas.
 */
export const RESILIENCE_JITTER_RATIO = 0.2;
