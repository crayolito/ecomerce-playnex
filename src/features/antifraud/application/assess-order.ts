import { toBob } from "../domain/money";
import { assessFraudScore } from "../domain/score";
import { decideOutcome } from "../domain/decide";
import type {
  FraudOutcome,
  FraudScore,
  FraudSettingsSnapshot,
  FraudSignalCode,
} from "../domain/types";

export type AssessmentFacts = {
  currency: "BOB" | "USD";
  /** `orders.total` tal como está guardado (string decimal). */
  total: string;
  /** `orders.fx_rate_to_bob` congelada en la compra. */
  fxRateToBob: string;
  paymentMethod: string | null;
  accountAgeHours: number | null;
  priorPaidLikeCount: number;
  recentOrdersInWindow: number;
  /** Hit duro de capa B en el gate (A siempre false). */
  hardHold?: boolean;
  hardHoldCodes?: readonly FraudSignalCode[];
};

export type AssessmentFailureCode = "CURRENCY_RATE_MISSING" | "SETTINGS_MISSING";

export type AssessmentResult =
  | {
      ok: true;
      amountBob: string;
      score: FraudScore;
      outcome: FraudOutcome;
    }
  | { ok: false; code: AssessmentFailureCode };

/**
 * Evaluación pura del pedido pagado (sin I/O): monto de referencia en BOB,
 * puntaje y decisión. Devuelve el fallo en vez de inventar un monto o un
 * umbral: el caller hace fail-closed (nunca libera por default).
 */
export function assessOrder(
  facts: AssessmentFacts,
  settings: FraudSettingsSnapshot | null,
): AssessmentResult {
  const amountBob = toBob({
    amount: facts.total,
    currency: facts.currency,
    frozenRate: facts.fxRateToBob,
  });
  if (amountBob === null) return { ok: false, code: "CURRENCY_RATE_MISSING" };
  if (settings === null) return { ok: false, code: "SETTINGS_MISSING" };

  const amountUsd = facts.currency === "USD" ? facts.total : null;
  const signals = {
    currency: facts.currency,
    amountUsd,
    amountBob,
    paymentMethod: facts.paymentMethod ?? "",
    accountAgeHours: facts.accountAgeHours,
    priorPaidLikeCount: facts.priorPaidLikeCount,
    recentOrdersInWindow: facts.recentOrdersInWindow,
    hardHold: facts.hardHold ?? false,
    hardHoldCodes: [...(facts.hardHoldCodes ?? [])],
  };

  const score = assessFraudScore(signals, settings);
  const outcome = decideOutcome({
    score: score.score,
    amountBob,
    currency: facts.currency,
    amountUsd,
    signals,
    settings,
  });
  return { ok: true, amountBob, score, outcome };
}
