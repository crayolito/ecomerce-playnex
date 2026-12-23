/**
 * Formato y validación de montos decimales de pagos (strings, nunca float).
 * El monto esperado puede tener hasta 5 decimales (monto único Binance).
 */

const UNSIGNED_DECIMAL_RE = /^\d+(?:\.\d+)?$/;

/**
 * Normaliza un decimal de la BD para display/contrato: sin ceros sobrantes a la
 * derecha y con mínimo 2 decimales (`12.50000000` → `12.50`,
 * `10.00371000` → `10.00371`). No redondea: si el dato trae más precisión que la
 * mostrada, se conserva.
 */
export function normalizeExpectedAmount(value: string): string {
  const raw = value.trim();
  const match = /^(\d+)(?:\.(\d+))?$/.exec(raw);
  if (!match) throw new Error("invalid decimal amount");
  const integerPart = match[1]!;
  let fraction = (match[2] ?? "").replace(/0+$/, "");
  if (fraction.length < 2) fraction = fraction.padEnd(2, "0");
  return `${integerPart}.${fraction}`;
}

/** `true` solo para decimales estrictamente positivos (`amount > 0`), sin signo. */
export function isPositiveDecimal(value: unknown): value is string {
  if (typeof value !== "string") return false;
  if (!UNSIGNED_DECIMAL_RE.test(value)) return false;
  return /[1-9]/.test(value);
}
