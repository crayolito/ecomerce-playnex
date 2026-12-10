/**
 * Countdown del QR (AC-SF-13): lógica pura sobre `payment.expires_at`.
 * No lee `Date.now()`: el reloj entra como parámetro (inyectado por la vista/tests).
 */

/** Segundos restantes (entero, nunca negativo). Sin fecha o fecha inválida → 0. */
export function computeRemainingSeconds(
  expiresAt: string | null,
  nowMs: number,
): number {
  // Equivalente (STATUS.md): sin la guarda, `Date.parse(null)` → NaN → `Math.max(0, NaN)`…
  // Stryker disable next-line ConditionalExpression
  if (!expiresAt) return 0;
  const end = Date.parse(expiresAt);
  if (Number.isNaN(end)) return 0;
  return Math.max(0, Math.floor((end - nowMs) / 1000));
}

/**
 * ¿Venció? Sin fecha no hay vencimiento (payments puede tener `expires_at` null) y una
 * fecha ilegible no se interpreta como vencida: no se inventa el estado.
 */
export function isPaymentExpired(
  expiresAt: string | null,
  nowMs: number,
): boolean {
  // Equivalentes (STATUS.md): `Date.parse(null)`/`null` → NaN y `NaN <= nowMs` → false.
  // Stryker disable next-line ConditionalExpression
  if (!expiresAt) return false;
  const end = Date.parse(expiresAt);
  // Stryker disable next-line ConditionalExpression
  if (Number.isNaN(end)) return false;
  return end <= nowMs;
}

/** `MM:SS` (los minutos pueden pasar de 60; el vencimiento real es de ~20 min). */
export function formatRemaining(totalSeconds: number): string {
  // Equivalente (STATUS.md): con 0/-0 el resultado formateado es "00:00" en ambas ramas.
  // Stryker disable next-line EqualityOperator
  const safe = Number.isFinite(totalSeconds) && totalSeconds > 0
    ? Math.floor(totalSeconds)
    : 0;
  const minutes = Math.floor(safe / 60);
  const seconds = safe % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}
