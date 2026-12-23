import { compareBobAmounts } from "./money";
import type { FraudOutcome, FraudSettingsSnapshot, FraudSignals } from "./types";

export type DecideInput = {
  score: number;
  /** Monto de referencia en BOB (equivalente congelado para pedidos USD). */
  amountBob: string;
  /** Moneda del pedido para elegir el umbral (default BOB). */
  currency?: "USD" | "BOB";
  /** Total del pedido en USD cuando `currency === "USD"`. */
  amountUsd?: string | null;
  signals: FraudSignals;
  settings: FraudSettingsSnapshot;
};

/**
 * Decisión del gate (pura). Orden cerrado de la spec:
 * 1. `enabled=false` → normal (el caller marca SKIPPED y libera).
 * 2. hit duro B (override) → retención.
 * 3. monto ≥ revisión manual → retención.
 * 4. score ≥ banda alta → retención.
 * 5. score ≥ banda media y delay_minutes > 0 → demora.
 * 6. resto → normal.
 *
 * `enabled=false` gana sobre el hard hold: si el motor está apagado no se
 * retiene nada, pero el caller registra la ausencia de evaluación.
 */
export function decideOutcome(input: DecideInput): FraudOutcome {
  const { settings, signals, score, amountBob } = input;

  if (!settings.enabled) return "normal";
  if (signals.hardHold) return "retencion";

  const isUsdOrder = (input.currency ?? signals.currency) === "USD";
  const manualReview = isUsdOrder
    ? settings.manualReviewThresholdUsd
    : settings.manualReviewThresholdBob;
  const amount = isUsdOrder
    ? input.amountUsd ?? signals.amountUsd ?? null
    : amountBob;
  if (
    manualReview !== null &&
    amount !== null &&
    compareBobAmounts(amount, manualReview) >= 0
  ) {
    return "retencion";
  }

  if (score >= settings.scoreHoldAt) return "retencion";
  if (score >= settings.scoreDelayAt && settings.delayMinutes > 0) return "demora";
  return "normal";
}
