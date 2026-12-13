/**
 * Antigüedad de la tasa vigente USD→BOB (AC-FX-03, D11).
 * Puro y con `now` inyectado: la UI nunca usa el reloj del browser para esto.
 * Política v1 BLANDA (AC-FX-06): `stale` es solo advertencia, no bloquea el checkout.
 */

export type FxState = "fresh" | "review" | "stale";

export type FxFreshness = {
  state: FxState;
  /** Horas transcurridas (piso 0 para fechas futuras); `null` si la fecha no es parseable. */
  ageHours: number | null;
};

const HOUR_MS = 3_600_000;

/** Cortes exactos: `fresh ≤ 24 h`, `review ≤ 72 h`, `stale > 72 h`. */
export function fxFreshness(createdAt: string, now: Date): FxFreshness {
  const createdMs = Date.parse(createdAt);
  if (Number.isNaN(createdMs)) return { state: "stale", ageHours: null };
  const ageHours = Math.max(0, (now.getTime() - createdMs) / HOUR_MS);
  if (ageHours <= 24) return { state: "fresh", ageHours };
  if (ageHours <= 72) return { state: "review", ageHours };
  return { state: "stale", ageHours };
}
