/**
 * Matching de montos de pago — puro, sin I/O (spec `pagos-montos` R1–R5).
 *
 * Por qué existe: `payments.amount_expected` es `numeric(20,8)` y se lee como
 * `::text`, así que llega SIEMPRE con 8 decimales (`"10.00000000"`). Comparar
 * con centavos rechazaba el monto exacto y dejaba inalcanzable la confirmación
 * de Binance Pay. Acá el valor se compara exacto sobre el dominio real.
 *
 * Reglas: parseo exacto con `BigInt` (nunca `Number`/float), equivalencia de
 * representación (ceros a la derecha no cambian el monto), tolerancia 0 y
 * ninguna clase de redondeo. Fail-closed: lo no decidible es `MISMATCH`.
 */

export type AmountMatch = "MATCH" | "MISMATCH";

/** `numeric(20,8)`: 12 dígitos enteros + 8 decimales como máximo. */
const MAX_INTEGER_DIGITS = 12;
const MAX_FRACTION_DIGITS = 8;

/** R1: sin signo, sin exponente, sin comas, con dígitos a ambos lados del punto. */
const DECIMAL_RE = /^(\d+)(?:\.(\d+))?$/;

type Decimal = { units: bigint; scale: number };

function pow10(exp: number): bigint {
  return BigInt(`1${"0".repeat(exp)}`);
}

/**
 * R1 — parseo exacto. `null` significa "no decidible" (nunca lanza): el caller
 * lo trata como `MISMATCH`, jamás como `MATCH`.
 */
function parseAmount(raw: string | null): Decimal | null {
  if (raw === null) return null;
  const match = DECIMAL_RE.exec(raw.trim());
  if (!match) return null;
  const frac = match[2] ?? "";
  return { units: BigInt(`${match[1]}${frac}`), scale: frac.length };
}

/** R3 — equivalencia de representación: quita ceros a la derecha de la fracción. */
function normalize({ units, scale }: Decimal): Decimal {
  let u = units;
  let s = scale;
  while (s > 0 && u % BigInt(10) === BigInt(0)) {
    u /= BigInt(10);
    s -= 1;
  }
  return { units: u, scale: s };
}

/** R2 — ¿cabe en `numeric(20,8)`? Los ceros a la derecha no son decimales significativos. */
function fitsDecimalDomain(value: Decimal): boolean {
  if (value.scale > MAX_FRACTION_DIGITS) return false;
  const integerPart = value.units / pow10(value.scale);
  return integerPart.toString().length <= MAX_INTEGER_DIGITS;
}

type Comparison = "MATCH" | "DIFFERENT" | "UNPARSEABLE" | "OUT_OF_DOMAIN";

/** R1–R4 en una sola pasada, conservando el motivo para el modo de falla. */
function compareAmounts(
  expectedRaw: string | null,
  receivedRaw: string | null,
): Comparison {
  const expected = parseAmount(expectedRaw);
  const received = parseAmount(receivedRaw);
  if (expected === null || received === null) return "UNPARSEABLE";

  const a = normalize(expected);
  const b = normalize(received);
  if (!fitsDecimalDomain(a) || !fitsDecimalDomain(b)) return "OUT_OF_DOMAIN";

  const scale = Math.max(a.scale, b.scale);
  const left = a.units * pow10(scale - a.scale);
  const right = b.units * pow10(scale - b.scale);
  return left === right ? "MATCH" : "DIFFERENT";
}

/**
 * R4/R5 — ¿son el mismo monto? Comparación exacta, sin redondear ni truncar.
 * Un solo "satoshi" de diferencia (`1e-8`) es `MISMATCH`.
 */
export function amountsMatch(
  expectedRaw: string | null,
  receivedRaw: string | null,
): AmountMatch {
  return compareAmounts(expectedRaw, receivedRaw) === "MATCH"
    ? "MATCH"
    : "MISMATCH";
}

/** Motivos internos de revisión (van a `payments.failure_reason`; nunca al cliente). */
export const PAYMENT_FAILURE_REASON = {
  AMOUNT_MISMATCH: "PAYMENT_AMOUNT_MISMATCH",
  AMOUNT_UNPARSEABLE: "PAYMENT_AMOUNT_UNPARSEABLE",
  CURRENCY_MISMATCH: "PAYMENT_CURRENCY_MISMATCH",
} as const;

export type PaymentFailureReason =
  (typeof PAYMENT_FAILURE_REASON)[keyof typeof PAYMENT_FAILURE_REASON];

/**
 * Resultado tri-estado del matching de un pago USD (spec → Modo de falla).
 * Un `boolean` no alcanza: `NOT_YET` reintenta y `MISMATCH` bloquea.
 */
export type UsdPaymentMatch =
  | { result: "MATCH" }
  | { result: "NOT_YET" }
  | { result: "MISMATCH"; reason: PaymentFailureReason };

export type UsdPaymentClassifyInput = {
  /** Estado que reporta el proveedor (`PAID`/...). */
  providerStatus: string;
  /** Moneda fiat que reporta el proveedor. */
  providerCurrency: string | null;
  /** Monto fiat del proveedor tal cual llega (string; nunca se reinterpreta con float). */
  providerAmount: string | null;
  /** `payments.currency` — el pago debe ser USD para compararse contra el total USD. */
  expectedCurrency: string;
  /** `payments.amount_expected` (`numeric(20,8)` leído como `::text`). */
  expectedAmount: string;
};

/**
 * Clasificador único de webhook y poll.
 * Nunca compara `totalFee` (posible settlement) ni `amount_bob`.
 */
export function classifyUsdPayment(
  input: UsdPaymentClassifyInput,
): UsdPaymentMatch {
  if (input.providerStatus !== "PAID") return { result: "NOT_YET" };
  if (input.providerCurrency !== "USD" || input.expectedCurrency !== "USD") {
    return {
      result: "MISMATCH",
      reason: PAYMENT_FAILURE_REASON.CURRENCY_MISMATCH,
    };
  }
  const comparison = compareAmounts(input.expectedAmount, input.providerAmount);
  if (comparison === "MATCH") return { result: "MATCH" };
  // Fuera de `numeric(20,8)` no es un formato roto sino un monto que no puede
  // ser el esperado: se rotula como diferencia, no como ilegible.
  if (comparison === "UNPARSEABLE") {
    return {
      result: "MISMATCH",
      reason: PAYMENT_FAILURE_REASON.AMOUNT_UNPARSEABLE,
    };
  }
  return { result: "MISMATCH", reason: PAYMENT_FAILURE_REASON.AMOUNT_MISMATCH };
}
