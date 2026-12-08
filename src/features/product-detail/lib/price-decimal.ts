import "server-only";

// Aritmética decimal exacta sobre strings (numeric de PG). Los floats de JS
// no representan 6.96 ni 0.1 y el dinero no tolera ese error.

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

export function multiplyDecimal(a: string, b: string): string {
  const x = parse(a);
  const y = parse(b);
  return format({ units: x.units * y.units, scale: x.scale + y.scale });
}

/** a / b redondeado HACIA ARRIBA a `fractionDigits`: nunca subestima un costo. */
export function divideDecimalCeil(a: string, b: string, fractionDigits: number): string {
  const x = parse(a);
  const y = parse(b);
  if (y.units === BigInt(0)) throw new Error("división por cero");
  const numerator = x.units * pow10(y.scale + fractionDigits);
  const denominator = y.units * pow10(x.scale);
  const quotient = numerator / denominator;
  const exact = quotient * denominator === numerator;
  return format({ units: exact ? quotient : quotient + BigInt(1), scale: fractionDigits });
}

export function compareDecimal(a: string, b: string): -1 | 0 | 1 {
  const x = parse(a);
  const y = parse(b);
  const scale = Math.max(x.scale, y.scale);
  const left = x.units * pow10(scale - x.scale);
  const right = y.units * pow10(scale - y.scale);
  if (left === right) return 0;
  // Stryker disable next-line EqualityOperator: left<=right es equivalente (igualdad ya retornó)
  return left < right ? -1 : 1;
}
