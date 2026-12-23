import { compareBobAmounts } from "./money";
import type {
  FraudScore,
  FraudSettingsSnapshot,
  FraudSignalCode,
  FraudSignals,
  PaymentMethodCode,
} from "./types";

function isCrypto(method: PaymentMethodCode): boolean {
  return method === "binance_pay";
}

/**
 * Puntaje puro (sin I/O). Defaults del núcleo compartido:
 * alto valor 30 · revisión manual 20 · cuenta nueva 20 · primera compra 10 ·
 * ráfaga 15 · cripto 5. Los knobs B nacen en 0 y solo suman si el admin los sube.
 *
 * `MANUAL_REVIEW_AMOUNT` se emite aunque `decideOutcome` retenga por monto
 * (la señal describe el hecho; la decisión es otra capa).
 */
export function assessFraudScore(
  signals: FraudSignals,
  settings: FraudSettingsSnapshot,
): FraudScore {
  const codes: FraudSignalCode[] = [];
  let score = 0;

  const isUsdOrder = signals.currency === "USD";
  const amountForThreshold = isUsdOrder ? signals.amountUsd ?? null : signals.amountBob;
  const highValue = isUsdOrder
    ? settings.highValueThresholdUsd
    : settings.highValueThresholdBob;
  if (
    highValue !== null &&
    amountForThreshold !== null &&
    compareBobAmounts(amountForThreshold, highValue) >= 0
  ) {
    score += settings.points.highValue;
    codes.push("HIGH_VALUE");
  }

  const manualReview = isUsdOrder
    ? settings.manualReviewThresholdUsd
    : settings.manualReviewThresholdBob;
  if (
    manualReview !== null &&
    amountForThreshold !== null &&
    compareBobAmounts(amountForThreshold, manualReview) >= 0
  ) {
    score += settings.points.manualReview;
    codes.push("MANUAL_REVIEW_AMOUNT");
  }

  if (
    signals.accountAgeHours !== null &&
    signals.accountAgeHours < settings.newAccountMaxHours
  ) {
    score += settings.points.newAccount;
    codes.push("NEW_ACCOUNT_OR_EMAIL");
  }

  if (signals.priorPaidLikeCount === 0) {
    score += settings.points.firstPurchase;
    codes.push("FIRST_PURCHASE");
  }

  if (signals.recentOrdersInWindow >= settings.burstCount) {
    score += settings.points.burst;
    codes.push("BURST_ORDERS");
  }

  if (isCrypto(signals.paymentMethod)) {
    score += settings.points.crypto;
    codes.push("CRYPTO_PAYMENT");
  }

  for (const code of signals.hardHoldCodes) {
    if (codes.includes(code)) continue;
    codes.push(code);
  }
  // `ck points_ip_blocked >= 0` (0006): sumar 0 es no-op, así que la guarda
  // `ipBlocked > 0` es redundante y solo produce un mutante equivalente
  // (`> 0` → `true` con ipBlocked=0 suma 0 y no cambia el resultado). Sin guarda,
  // el hit duro basta y no hace falta ningún `Stryker disable` en esta rama.
  if (signals.hardHold) {
    score += settings.points.ipBlocked;
  }

  return { score, codes };
}
