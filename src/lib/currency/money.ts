import type { StoreCurrency } from "./store-currency";

/**
 * Display de dinero. El monto llega como string decimal ya resuelto por el servidor
 * (`ResolvedUnitPrice.amount`, numeric(14,2)); acá solo se formatea y se multiplica por una
 * cantidad entera. Nunca convierte moneda ni elige columna de precio.
 */
const AMOUNT_RE = /^(\d+)(?:\.(\d{1,2}))?$/;

export function amountToCents(amount: string): number {
  const match = AMOUNT_RE.exec(amount);
  if (!match) throw new Error("amountToCents: monto decimal inválido");
  const whole = Number(match[1]);
  const fraction = Number((match[2] ?? "").padEnd(2, "0"));
  const cents = whole * 100 + fraction;
  if (!Number.isSafeInteger(cents)) throw new Error("amountToCents: monto fuera de rango");
  return cents;
}

export function centsToAmount(cents: number): string {
  if (!Number.isSafeInteger(cents) || cents < 0) {
    throw new Error("centsToAmount: centavos debe ser un entero >= 0");
  }
  const whole = Math.trunc(cents / 100);
  const fraction = cents % 100;
  return `${whole}.${fraction < 10 ? `0${fraction}` : fraction}`;
}

/** Símbolo de display: BOB usa el boliviano (Bs), USD mantiene su código. */
const CURRENCY_DISPLAY: Record<StoreCurrency, string> = {
  BOB: "Bs",
  USD: "USD",
};

/**
 * es-BO: punto para miles y coma para decimales, sin pasar por float.
 * `centsToAmount` da `1250.50`; acá se vuelve `1.250,50`.
 */
function groupEsBo(amountDecimal: string): string {
  const [whole, fraction] = amountDecimal.split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${grouped},${fraction}`;
}

export function formatCents(cents: number, currency: StoreCurrency): string {
  return `${CURRENCY_DISPLAY[currency]} ${groupEsBo(centsToAmount(cents))}`;
}

export function formatMoney(amount: string, currency: StoreCurrency): string {
  return formatCents(amountToCents(amount), currency);
}

const EXTENDED_AMOUNT_RE = /^(\d+)(?:\.(\d+))?$/;

/**
 * Normaliza un monto decimal extendido (p. ej. `numeric(20,8)` de pagos) a 2
 * decimales para display de tienda, con redondeo half-up determinista en
 * BigInt (sin float). Un valor no numérico sigue siendo error.
 */
export function normalizeStoreAmount(amount: string): string {
  const match = EXTENDED_AMOUNT_RE.exec(amount);
  if (!match) throw new Error("normalizeStoreAmount: monto decimal inválido");
  const whole = BigInt(match[1]!);
  const fraction = match[2] ?? "";
  let cents = whole * BigInt(100) + BigInt(fraction.slice(0, 2).padEnd(2, "0"));
  if (fraction.length > 2 && fraction[2]! >= "5") cents += BigInt(1);
  const wholeOut = cents / BigInt(100);
  const fractionOut = cents % BigInt(100);
  return `${wholeOut.toString()}.${fractionOut.toString().padStart(2, "0")}`;
}

/** Formatea para display de tienda tolerando escalas extendidas de pagos. */
export function formatStoreMoney(amount: string, currency: StoreCurrency): string {
  return `${CURRENCY_DISPLAY[currency]} ${groupEsBo(normalizeStoreAmount(amount))}`;
}

/** Total de línea: monto unitario × cantidad entera (aritmética entera sobre centavos). */
export function multiplyAmountByQuantity(amount: string, quantity: number): number {
  if (!Number.isSafeInteger(quantity) || quantity < 1) {
    throw new Error("multiplyAmountByQuantity: cantidad debe ser un entero >= 1");
  }
  return amountToCents(amount) * quantity;
}

/** Negativo si a < b, 0 si iguales, positivo si a > b. */
export function compareAmounts(a: string, b: string): number {
  return amountToCents(a) - amountToCents(b);
}
