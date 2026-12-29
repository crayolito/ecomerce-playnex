/**
 * Dominio puro de la recarga de billetera (`recarga-billetera-binance` S2/S3/S5/S7).
 * Sin I/O, sin `Date.now()`: fechas y cuentas entran como parámetros.
 * Aritmética decimal exacta con BigInt (nunca float).
 */
import { bobEquivalentFromUsd } from "../../../lib/currency/bob-equivalent";
import { usdCentsRatio } from "../../../lib/currency/wallet-money";
import { compareBobAmounts } from "../../antifraud/domain/money";

export const WALLET_TOPUP_MIN_BOB = "20.00";
export const WALLET_TOPUP_MAX_BOB = "500.00";
export const WALLET_TOPUP_DAILY_LIMIT_BOB = "1000.00";
export const WALLET_TOPUP_TTL_MS = 15 * 60_000;
export const WALLET_TOPUP_RESERVATION_MS = 24 * 60 * 60_000;
export const WALLET_TOPUP_CREATED_CLOCK_SKEW_MS = 60_000;
export const WALLET_TOPUP_BURST_COUNT = 3;
export const WALLET_TOPUP_BURST_WINDOW_MS = 60 * 60_000;

const BOB_INPUT_RE = /^\d+(?:\.\d{1,2})?$/;
const DECIMAL_RE = /^(\d+)(?:\.(\d+))?$/;

type Decimal = { units: bigint; scale: number };

function pow10(exp: number): bigint {
  return BigInt(`1${"0".repeat(exp)}`);
}

function parseDecimal(value: string): Decimal | null {
  const match = DECIMAL_RE.exec(value.trim());
  if (!match) return null;
  const frac = match[2] ?? "";
  return { units: BigInt(`${match[1]}${frac}`), scale: frac.length };
}

function formatScaled(units: bigint, scale: number): string {
  const digits = units.toString().padStart(scale + 1, "0");
  return `${digits.slice(0, -scale)}.${digits.slice(-scale)}`;
}

/**
 * Normaliza un monto ingresado en Bs: hasta 2 decimales, sin signo.
 * Devuelve el valor canónico con 2 decimales o `null` si el formato es inválido.
 */
export function parseTopupAmountBob(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!BOB_INPUT_RE.test(trimmed)) return null;
  const [whole, fraction = ""] = trimmed.split(".");
  const cents = BigInt(whole) * BigInt(100) + BigInt(fraction.padEnd(2, "0"));
  if (cents <= BigInt(0)) return null;
  return formatScaled(cents, 2);
}

/** Valida formato y rango fijo Bs 20–500. */
export function validateTopupAmountBob(
  raw: unknown,
): { ok: true; amountBob: string } | { ok: false } {
  const amountBob = parseTopupAmountBob(raw);
  if (amountBob === null) return { ok: false };
  if (
    compareBobAmounts(amountBob, WALLET_TOPUP_MIN_BOB) < 0 ||
    compareBobAmounts(amountBob, WALLET_TOPUP_MAX_BOB) > 0
  ) {
    return { ok: false };
  }
  return { ok: true, amountBob };
}

const USD_INPUT_MAX_LENGTH = 16;

function validRate(rate: string | null): rate is string {
  if (rate === null) return false;
  const parsed = parseDecimal(rate);
  return parsed !== null && parsed.units > BigInt(0);
}

function bobCents(limitBob: string): bigint {
  return BigInt(limitBob.replace(".", ""));
}

/** Smallest USD cents whose half-up BOB equivalent reaches `centsBob`. */
function firstUsdCentsReaching(centsBob: bigint, rate: string): bigint {
  // The rounding threshold is half a cent below, so work with twice the value.
  const { numerator, denominator } = usdCentsRatio(formatScaled(centsBob * BigInt(2) - BigInt(1), 2), rate);
  const divisor = denominator * BigInt(2);
  return (numerator + divisor - BigInt(1)) / divisor;
}

/** Largest USD cents whose half-up BOB equivalent stays within `limitBob`. */
function lastUsdCentsWithin(limitBob: string, rate: string): bigint {
  return firstUsdCentsReaching(bobCents(limitBob) + BigInt(1), rate) - BigInt(1);
}

export type TopupLimitsUsd = { minUsd: string; maxUsd: string; dailyUsd: string };

/** The fixed Bs limits expressed as the exact USD range the server accepts. */
export function topupLimitsUsd(rateUsdToBob: string | null): TopupLimitsUsd | null {
  if (!validRate(rateUsdToBob)) return null;
  const rate = rateUsdToBob.trim();
  let min = firstUsdCentsReaching(bobCents(WALLET_TOPUP_MIN_BOB), rate);
  if (min < BigInt(1)) min = BigInt(1);
  const max = lastUsdCentsWithin(WALLET_TOPUP_MAX_BOB, rate);
  if (min > max) return null;
  return {
    minUsd: formatScaled(min, 2),
    maxUsd: formatScaled(max, 2),
    dailyUsd: formatScaled(lastUsdCentsWithin(WALLET_TOPUP_DAILY_LIMIT_BOB, rate), 2),
  };
}

/** USD mode: the input is `base_usdt` and the limits apply to its BOB equivalent. */
export function validateTopupAmountUsd(
  raw: unknown,
  rateUsdToBob: string,
): { ok: true; amountUsd: string; amountBob: string } | { ok: false } {
  if (typeof raw !== "string" || raw.length > USD_INPUT_MAX_LENGTH || !validRate(rateUsdToBob)) {
    return { ok: false };
  }
  const amountUsd = parseTopupAmountBob(raw);
  if (amountUsd === null) return { ok: false };
  const checked = validateTopupAmountBob(bobEquivalentFromUsd(amountUsd, rateUsdToBob.trim()));
  return checked.ok ? { ok: true, amountUsd, amountBob: checked.amountBob } : { ok: false };
}

/**
 * Cotiza `base_usdt = ceil(amountBob / rate, 2)` con BigInt.
 * `rate` es la tasa vigente USD→BOB (Bs por 1 USD). `null` = entrada inválida.
 */
export function quoteBaseUsdt(
  amountBob: string,
  rateUsdToBob: string,
): string | null {
  const amount = parseDecimal(amountBob);
  const rate = parseDecimal(rateUsdToBob);
  if (!amount || !rate || rate.units <= BigInt(0) || amount.units <= BigInt(0)) {
    return null;
  }
  // (A / 10^a) / (R / 10^r) * 100 = A * 10^(r + 2) / (R * 10^a)
  const numerator = amount.units * pow10(rate.scale) * BigInt(100);
  const denominator = rate.units * pow10(amount.scale);
  const cents = (numerator + denominator - BigInt(1)) / denominator;
  if (cents <= BigInt(0)) return null;
  return formatScaled(cents, 2);
}

/** Tope diario fijo (24 h): `used + amount > 1000` → rechazo. Fail-closed si no se puede comparar. */
export function wouldExceedDailyTopupLimit(
  usedBob: string,
  amountBob: string,
): boolean {
  const used = parseDecimal(usedBob);
  const amount = parseDecimal(amountBob);
  if (!used || !amount) return true;
  const scale = Math.max(used.scale, amount.scale, 2);
  const usedScaled = used.units * pow10(scale - used.scale);
  const amountScaled = amount.units * pow10(scale - amount.scale);
  const limit = BigInt(1000) * pow10(scale);
  return usedScaled + amountScaled > limit;
}

/** `transactionTime` posterior al vencimiento → pago tardío (mismo monto/código reservado). */
export function isTopupLate(
  expiresAt: Date | string,
  transactionTimeMs: number,
): boolean {
  const expiresMs =
    expiresAt instanceof Date ? expiresAt.getTime() : new Date(expiresAt).getTime();
  return transactionTimeMs > expiresMs;
}

/** Nota de la transacción: ausente/vacía se acepta; si viene, debe coincidir exacto. */
export function noteMatchesTopup(
  note: string | null,
  noteCode: string,
): boolean {
  if (note === null || note === "") return true;
  return note === noteCode;
}

/**
 * Ventana de candidato: la recarga se creó hasta 60 s después de la transacción
 * (`created_at <= transactionTime + 60 s`) y dentro de 24 h previas.
 */
export function isTopupCandidateWindow(
  createdAt: Date | string,
  transactionTimeMs: number,
): boolean {
  const createdMs =
    createdAt instanceof Date ? createdAt.getTime() : new Date(createdAt).getTime();
  if (!Number.isFinite(createdMs)) return false;
  return (
    createdMs <= transactionTimeMs + WALLET_TOPUP_CREATED_CLOCK_SKEW_MS &&
    createdMs >= transactionTimeMs - WALLET_TOPUP_RESERVATION_MS
  );
}

export type TopupStatus =
  | "created"
  | "pending"
  | "confirmed"
  | "late_confirmed"
  | "expired"
  | "mismatch"
  | "review"
  | "rejected";

/** Estados que bloquean una nueva recarga abierta (índice `uq_wallet_topups_one_open`). */
export function isOpenTopupStatus(status: string): boolean {
  return status === "created" || status === "pending" || status === "review";
}

/** Estados que pueden acreditar crédito al confirmar (normal o tardío). */
export function isCreditableTopupStatus(status: string): boolean {
  return status === "created" || status === "pending";
}
