import "server-only";

/**
 * Dinero de Pagos: strings decimal (numeric PG). Nunca float.
 * Conversión USD→BOB: half-up a 2 decimales (spec amount_bob).
 */

type Decimal = { units: bigint; scale: number };

const DECIMAL_RE = /^(\d+)(?:\.(\d+))?$/;

function pow10(exp: number): bigint {
  return BigInt(`1${"0".repeat(exp)}`);
}

function parse(value: string): Decimal {
  const match = DECIMAL_RE.exec(value);
  if (!match) throw new Error("decimal inválido");
  const frac = match[2] ?? "";
  return { units: BigInt(`${match[1]}${frac}`), scale: frac.length };
}

function format({ units, scale }: Decimal): string {
  const digits = units.toString().padStart(Math.max(scale, 0) + 1, "0");
  if (scale === 0) return digits;
  return `${digits.slice(0, -scale)}.${digits.slice(-scale)}`;
}

/** Escala a exactamente `fractionDigits` sin redondeo (pad o trunc de cola). Pedidos BOB ya vienen (14,2). */
function toScale(value: string, fractionDigits: number): string {
  const d = parse(value);
  if (d.scale === fractionDigits) return format(d);
  if (d.scale < fractionDigits) {
    return format({
      units: d.units * pow10(fractionDigits - d.scale),
      scale: fractionDigits,
    });
  }
  const drop = d.scale - fractionDigits;
  return format({ units: d.units / pow10(drop), scale: fractionDigits });
}

/** Negativo si a < b, 0 si iguales, positivo si a > b. */
export function compareDecimals(a: string, b: string): number {
  const x = parse(a);
  const y = parse(b);
  const scale = Math.max(x.scale, y.scale);
  const left = x.units * pow10(scale - x.scale);
  const right = y.units * pow10(scale - y.scale);
  if (left === right) return 0;
  return left < right ? -1 : 1;
}

/**
 * Equivalente BOB de un total USD con FX congelado.
 * `round_half_up(total × fxFrozen, 14, 2)` — escala final 2.
 */
export function bobEquivalentFromUsd(totalUsd: string, fxFrozen: string): string {
  const x = parse(totalUsd);
  const y = parse(fxFrozen);
  const productScale = x.scale + y.scale;
  const productUnits = x.units * y.units;
  const fractionDigits = 2;

  if (productScale <= fractionDigits) {
    return format({
      units: productUnits * pow10(fractionDigits - productScale),
      scale: fractionDigits,
    });
  }

  const drop = productScale - fractionDigits;
  const divisor = pow10(drop);
  const quotient = productUnits / divisor;
  const remainder = productUnits % divisor;
  const half = divisor / BigInt(2);
  const rounded = remainder >= half ? quotient + BigInt(1) : quotient;
  return format({ units: rounded, scale: fractionDigits });
}

/** amount_bob desde pedido: BOB = total; USD = half-up(total × fx). */
export function amountBobFromOrder(input: {
  currency: "BOB" | "USD";
  total: string;
  fxRateToBob: string;
}): string {
  if (input.currency === "BOB") return toScale(input.total, 2);
  return bobEquivalentFromUsd(input.total, input.fxRateToBob);
}
