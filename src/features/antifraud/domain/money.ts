/**
 * Conversión a BOB de referencia, pura y con strings (nunca float).
 * Pedido BOB: el total ya está en BOB (no se multiplica).
 * Pedido USD: total × `orders.fx_rate_to_bob` congelada, half-up a 2 decimales.
 */

type Decimal = { units: bigint; scale: number };

const DECIMAL_RE = /^(\d+)(?:\.(\d+))?$/;

function pow10(exp: number): bigint {
  return BigInt(`1${"0".repeat(exp)}`);
}

function parse(value: string): Decimal {
  const match = DECIMAL_RE.exec(value.trim());
  if (!match) throw new Error("decimal inválido");
  const frac = match[2] ?? "";
  return { units: BigInt(`${match[1]}${frac}`), scale: frac.length };
}

function format({ units, scale }: Decimal): string {
  const digits = units.toString().padStart(Math.max(scale, 0) + 1, "0");
  if (scale === 0) return digits;
  return `${digits.slice(0, -scale)}.${digits.slice(-scale)}`;
}

/** Escala exacta (14,2) sin redondear: truncar la cola no aplica a BOB, que ya viene (14,2). */
function toScale2(value: string): string {
  const d = parse(value);
  if (d.scale === 2) return format(d);
  if (d.scale < 2) return format({ units: d.units * pow10(2 - d.scale), scale: 2 });
  return format({ units: d.units / pow10(d.scale - 2), scale: 2 });
}

/** Negativo si a < b, 0 si iguales, positivo si a > b. Strings decimales, sin float. */
export function compareBobAmounts(a: string, b: string): number {
  const x = parse(a);
  const y = parse(b);
  const scale = Math.max(x.scale, y.scale);
  const left = x.units * pow10(scale - x.scale);
  const right = y.units * pow10(scale - y.scale);
  if (left === right) return 0;
  return left < right ? -1 : 1;
}

export type ToBobInput = {
  amount: string;
  currency: "BOB" | "USD";
  /** `orders.fx_rate_to_bob` congelada. Obligatoria para USD > 0. */
  frozenRate: string | null;
};

/**
 * Monto de referencia en BOB.
 * USD sin tasa (null, vacía, no numérica o <= 0) → `null`: el caller hace fail-closed.
 */
export function toBob(input: ToBobInput): string | null {
  if (input.currency === "BOB") return toScale2(input.amount);

  const rate = input.frozenRate?.trim() ?? "";
  if (rate.length === 0) return null;

  let parsedRate: Decimal;
  let parsedAmount: Decimal;
  try {
    parsedRate = parse(rate);
    parsedAmount = parse(input.amount);
  } catch {
    return null;
  }
  if (parsedRate.units <= BigInt(0)) return null;

  const productUnits = parsedAmount.units * parsedRate.units;
  const productScale = parsedAmount.scale + parsedRate.scale;
  const fractionDigits = 2;

  if (productScale <= fractionDigits) {
    return format({
      units: productUnits * pow10(fractionDigits - productScale),
      scale: fractionDigits,
    });
  }

  const divisor = pow10(productScale - fractionDigits);
  const quotient = productUnits / divisor;
  const remainder = productUnits % divisor;
  const half = divisor / BigInt(2);
  const rounded = remainder >= half ? quotient + BigInt(1) : quotient;
  return format({ units: rounded, scale: fractionDigits });
}
