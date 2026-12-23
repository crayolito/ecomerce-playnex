/**
 * Evaluación de riesgo de recargas de billetera (S7) — pura, sin I/O.
 *
 * Reglas fijas (aplican siempre, aun con el motor apagado):
 * - 3.ª recarga creada en la última hora (`BURST_ORDERS`)
 * - cuenta con menos de 24 h y monto ≥ Bs 250 (`NEW_ACCOUNT_OR_EMAIL` + motivo fijo)
 * - IP bloqueada (`IP_BLOCKED`)
 *
 * Con el motor encendido además puntúa con `assessFraudScore`/`decideOutcome`
 * (señales adaptadas a recarga: cripto, monto alto, revisión manual, cuenta
 * nueva, primera recarga, ráfaga y multicuenta si el control está activo).
 * Cualquier datos imposible de evaluar → fail-closed `review`.
 */
import { compareBobAmounts } from "./money";
import { assessFraudScore } from "./score";
import { decideOutcome } from "./decide";
import type {
  FraudSettingsSnapshot,
  FraudSignalCode,
  FraudSignals,
} from "./types";

export const WALLET_TOPUP_BURST_LIMIT = 3;
export const WALLET_TOPUP_NEW_ACCOUNT_MAX_HOURS = 24;
export const WALLET_TOPUP_FIXED_REVIEW_AMOUNT_BOB = "250.00";

export type TopupRiskFacts = {
  amountBob: string;
  /** Horas desde la creación de la cuenta; `null` si no hay dato. */
  accountAgeHours: number | null;
  /** Recargas confirmadas previas (para `FIRST_PURCHASE`). */
  priorConfirmedTopups: number;
  /** Recargas creadas en la hora previa incluyendo la actual. */
  topupsInLastHour: number;
  ipBlocked: boolean;
  multiAccountIp: boolean;
  multiAccountFingerprint: boolean;
};

export type TopupRiskResult = {
  outcome: "normal" | "review";
  /** Señales/motivos para `review_reason` y auditoría. */
  codes: FraudSignalCode[];
  score: number | null;
  engineEnabled: boolean;
};

function dedupe(codes: readonly FraudSignalCode[]): FraudSignalCode[] {
  const out: FraudSignalCode[] = [];
  for (const code of codes) {
    if (!out.includes(code)) out.push(code);
  }
  return out;
}

function fixedReviewCodes(facts: TopupRiskFacts): FraudSignalCode[] {
  const codes: FraudSignalCode[] = [];
  if (facts.ipBlocked) codes.push("IP_BLOCKED");
  if (facts.topupsInLastHour >= WALLET_TOPUP_BURST_LIMIT) {
    codes.push("BURST_ORDERS");
  }
  if (
    facts.accountAgeHours !== null &&
    facts.accountAgeHours < WALLET_TOPUP_NEW_ACCOUNT_MAX_HOURS &&
    compareBobAmounts(facts.amountBob, WALLET_TOPUP_FIXED_REVIEW_AMOUNT_BOB) >= 0
  ) {
    codes.push("NEW_ACCOUNT_OR_EMAIL");
  }
  return dedupe(codes);
}

export function assessTopupRisk(
  facts: TopupRiskFacts,
  settings: FraudSettingsSnapshot | null,
): TopupRiskResult {
  const fixed = fixedReviewCodes(facts);

  if (settings === null) {
    return {
      outcome: "review",
      codes: dedupe([...fixed, "ASSESSMENT_FAILED"]),
      score: null,
      engineEnabled: false,
    };
  }

  if (!settings.enabled) {
    return fixed.length > 0
      ? { outcome: "review", codes: fixed, score: null, engineEnabled: false }
      : { outcome: "normal", codes: ["SKIPPED"], score: null, engineEnabled: false };
  }

  const multiHitCodes: FraudSignalCode[] = [];
  if (settings.multiAccountEnabled) {
    if (facts.multiAccountIp) multiHitCodes.push("MULTI_ACCOUNT_IP");
    if (facts.multiAccountFingerprint) {
      multiHitCodes.push("MULTI_ACCOUNT_FINGERPRINT");
    }
  }
  const hardHoldCodes = dedupe([...fixed, ...multiHitCodes]);
  const hardHold = facts.ipBlocked || multiHitCodes.length > 0;

  const signals: FraudSignals = {
    amountBob: facts.amountBob,
    paymentMethod: "binance_pay",
    accountAgeHours: facts.accountAgeHours,
    priorPaidLikeCount: facts.priorConfirmedTopups,
    recentOrdersInWindow: facts.topupsInLastHour,
    hardHold,
    hardHoldCodes,
  };

  const score = assessFraudScore(signals, settings);
  const outcome = decideOutcome({
    score: score.score,
    amountBob: facts.amountBob,
    signals,
    settings,
  });
  const review = fixed.length > 0 || outcome !== "normal";
  return {
    outcome: review ? "review" : "normal",
    codes: review ? dedupe([...fixed, ...score.codes]) : dedupe(score.codes),
    score: score.score,
    engineEnabled: true,
  };
}

/** Motivo persistido en `wallet_topups.review_reason` (códigos separados por coma). */
export function formatTopupReviewReason(
  codes: readonly FraudSignalCode[],
): string {
  return dedupe(codes).join(",");
}

/** Parsea `review_reason` a códigos; ignora vacíos/duplicados. */
export function parseTopupReviewReason(reason: string | null): string[] {
  if (!reason) return [];
  const out: string[] = [];
  for (const part of reason.split(",")) {
    const trimmed = part.trim();
    if (trimmed.length > 0 && !out.includes(trimmed)) out.push(trimmed);
  }
  return out;
}
