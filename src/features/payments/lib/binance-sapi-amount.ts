/**
 * Monto único y código de nota para el cobro Binance SAPI (puro, sin I/O).
 *
 * - Monto: `orders.total` (2 decimales) + 3 decimales extra (total 5), valor en
 *   1..999 → `10.00` genera `10.00001..10.00999` (999 montos por precio).
 * - Código: 5 caracteres del alfabeto exacto, aleatorio uniforme.
 * Aritmética con BigInt: nunca float.
 */
import { randomInt } from "node:crypto";
import { normalizeExpectedAmount } from "./payment-amount";

export const BINANCE_NOTE_CODE_ALPHABET = "ABCDEFGHJKMNPQRSTVWXYZ23456789";
export const BINANCE_NOTE_CODE_LENGTH = 5;
export const BINANCE_AMOUNT_EXTRA_DECIMALS = 3;
export const BINANCE_AMOUNT_SUFFIX_MAX = 999;
export const BINANCE_UNIQUE_AMOUNT_SLOTS_PER_PRICE = 999;
export const BINANCE_NOTE_CODE_RE = /^[ABCDEFGHJKMNPQRSTVWXYZ23456789]{5}$/;

const BASE_AMOUNT_RE = /^(\d+)(?:\.(\d{1,2}))?$/;
const EXTRA_SCALE = 10 ** BINANCE_AMOUNT_EXTRA_DECIMALS; // 1000
const TOTAL_SCALE = 100 * EXTRA_SCALE; // 100000 → 5 decimales

export type RandomInt = (maxExclusive: number) => number;

function defaultRandomInt(maxExclusive: number): number {
  return randomInt(maxExclusive);
}

function parseBaseToCents(baseAmount: string): bigint {
  const match = BASE_AMOUNT_RE.exec(baseAmount.trim());
  if (!match) throw new Error("invalid base amount");
  const integerPart = match[1]!;
  const fraction = (match[2] ?? "").padEnd(2, "0");
  return BigInt(integerPart) * BigInt(100) + BigInt(fraction);
}

function formatScaledUnits(units: bigint, scale: number): string {
  const digits = units.toString().padStart(scale + 1, "0");
  return `${digits.slice(0, -scale)}.${digits.slice(-scale)}`;
}

function isValidSuffix(suffix: number): boolean {
  return (
    Number.isInteger(suffix) &&
    suffix >= 1 &&
    suffix <= BINANCE_AMOUNT_SUFFIX_MAX
  );
}

/**
 * Suma `suffix` (1..999) como 3 decimales extra a un precio de 2 decimales.
 * Ej.: `("10.00", 371)` → `"10.00371"`.
 */
export function addUniqueAmountSuffix(
  baseAmount: string,
  suffix: number,
): string {
  if (!isValidSuffix(suffix)) throw new Error("invalid amount suffix");
  const cents = parseBaseToCents(baseAmount);
  const units = cents * BigInt(EXTRA_SCALE) + BigInt(suffix);
  return formatScaledUnits(units, 5);
}

/**
 * Devuelve el sufijo (1..999) que tiene `amount` respecto de `baseAmount`, o
 * `null` si el monto no pertenece a ese rango/escala.
 */
export function suffixFromUniqueAmount(
  baseAmount: string,
  amount: string,
): number | null {
  let normalized: string;
  try {
    normalized = normalizeExpectedAmount(amount);
  } catch {
    return null;
  }
  const match = /^(\d+)\.(\d{2,5})$/.exec(normalized);
  if (!match) return null;
  let cents: bigint;
  try {
    cents = parseBaseToCents(baseAmount);
  } catch {
    return null;
  }
  const fraction = match[2]!.padEnd(5, "0");
  const units = BigInt(match[1]!) * BigInt(TOTAL_SCALE) + BigInt(fraction);
  const baseUnits = cents * BigInt(EXTRA_SCALE);
  const diff = units - baseUnits;
  if (diff <= BigInt(0) || diff > BigInt(BINANCE_AMOUNT_SUFFIX_MAX)) return null;
  return Number(diff);
}

/**
 * Elige un sufijo libre 1..999 arrancando en un valor aleatorio y sondeando en
 * orden circular. Devuelve `null` si los 999 están usados.
 */
export function pickUniqueAmountSuffix(
  used: ReadonlySet<number>,
  nextInt: RandomInt = defaultRandomInt,
): number | null {
  if (used.size >= BINANCE_UNIQUE_AMOUNT_SLOTS_PER_PRICE) return null;
  const start = nextInt(BINANCE_UNIQUE_AMOUNT_SLOTS_PER_PRICE);
  if (!Number.isInteger(start) || start < 0 || start >= BINANCE_AMOUNT_SUFFIX_MAX) {
    throw new Error("invalid random start");
  }
  for (let i = 0; i < BINANCE_UNIQUE_AMOUNT_SLOTS_PER_PRICE; i += 1) {
    const candidate =
      ((start + i) % BINANCE_AMOUNT_SUFFIX_MAX) + 1;
    if (!used.has(candidate)) return candidate;
  }
  return null;
}

/** Código de nota de 5 caracteres del alfabeto exacto, uniforme. */
export function generateNoteCode(nextInt: RandomInt = defaultRandomInt): string {
  let out = "";
  for (let i = 0; i < BINANCE_NOTE_CODE_LENGTH; i += 1) {
    const index = nextInt(BINANCE_NOTE_CODE_ALPHABET.length);
    if (
      !Number.isInteger(index) ||
      index < 0 ||
      index >= BINANCE_NOTE_CODE_ALPHABET.length
    ) {
      throw new Error("invalid random index");
    }
    out += BINANCE_NOTE_CODE_ALPHABET[index];
  }
  return out;
}

export function isValidNoteCode(value: unknown): value is string {
  return typeof value === "string" && BINANCE_NOTE_CODE_RE.test(value);
}
