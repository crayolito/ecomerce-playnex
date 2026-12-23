/**
 * Tipos del dominio antifraude (puro: sin I/O, sin `server-only`).
 * Contrato estable entre application/data y Stryker.
 */

export type FraudSignalCode =
  | "HIGH_VALUE"
  | "MANUAL_REVIEW_AMOUNT"
  | "NEW_ACCOUNT_OR_EMAIL"
  | "FIRST_PURCHASE"
  | "BURST_ORDERS"
  | "CRYPTO_PAYMENT"
  | "IP_BLOCKED"
  | "DISPOSABLE_EMAIL"
  | "MULTI_ACCOUNT_IP"
  | "MULTI_ACCOUNT_FINGERPRINT"
  | "ASSESSMENT_FAILED"
  | "CURRENCY_RATE_MISSING"
  | "SKIPPED";

export type FraudOutcome = "normal" | "demora" | "retencion";

export type PaymentMethodCode = "binance_pay" | "qr_bob" | "wallet" | string;

/** Señales ya resueltas por `application` (el dominio no consulta la BD). */
export type FraudSignals = {
  /** Moneda del pedido evaluado (default BOB: recargas y pedidos históricos). */
  currency?: "USD" | "BOB";
  /** Total del pedido cuando `currency === "USD"`. */
  amountUsd?: string | null;
  amountBob: string;
  paymentMethod: PaymentMethodCode;
  /** null = sin historial suficiente (guest sin cuenta): no dispara nuevo/primera. */
  accountAgeHours: number | null;
  priorPaidLikeCount: number;
  recentOrdersInWindow: number;
  /** Hit duro de capa B en el gate: fuerza retención. */
  hardHold: boolean;
  hardHoldCodes: FraudSignalCode[];
};

export type FraudPoints = {
  highValue: number;
  manualReview: number;
  newAccount: number;
  firstPurchase: number;
  burst: number;
  crypto: number;
  /** Knobs B: nacen en 0 (no sumar puntos inventados). */
  ipBlocked: number;
  disposableEmail: number;
  multiAccount: number;
};

export type FraudSettingsSnapshot = {
  enabled: boolean;
  highValueThresholdUsd: string | null;
  manualReviewThresholdUsd: string | null;
  highValueThresholdBob: string | null;
  manualReviewThresholdBob: string | null;
  delayMinutes: number;
  scoreDelayAt: number;
  scoreHoldAt: number;
  points: FraudPoints;
  newAccountMaxHours: number;
  burstWindowMinutes: number;
  burstCount: number;
  blockIpEnabled: boolean;
  blockDisposableEmailEnabled: boolean;
  multiAccountEnabled: boolean;
  fingerprintEnabled: boolean;
  maxAccountsPerIp24h: number;
  maxAccountsPerFingerprint: number;
  multiAccountWindowHours: number;
};

export type FraudScore = {
  score: number;
  codes: FraudSignalCode[];
};
