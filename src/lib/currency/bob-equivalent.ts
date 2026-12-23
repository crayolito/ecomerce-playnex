/**
 * Conversión exacta USD→BOB con la regla única de la etapa B:
 * `round_half_up(totalUsd × fxFrozen, 14, 2)` (escala final 2), sin float.
 * Puro y client-safe para compartir la misma aritmética en servidor y preview admin.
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
