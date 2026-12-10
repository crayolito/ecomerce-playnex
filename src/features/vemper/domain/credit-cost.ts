/**
 * Costo canónico en USD para proveedores que cotizan en créditos (AC-V36).
 * Puro: sin BD, sin fetch. `half-up` a 4 decimales, hecho con enteros para no
 * arrastrar error de punto flotante (INV-2: dinero en `numeric`).
 */

export const COST_DECIMALS = 4;
const RATE_SCALE = 6; // `provider_accounts.credits_usd_rate` es numeric(14,6)

/** ¿Un crédito del proveedor vale algo en USD? Sin tasa no hay costo publicable. */
export function isCreditsRateUsable(rate: string | number | null | undefined): boolean {
  const parsed = parseRate(rate);
  return parsed !== null && parsed > BigInt(0);
}

function parseRate(rate: string | number | null | undefined): bigint | null {
  if (rate === null || rate === undefined) return null;
  const text = String(rate).trim();
  if (!/^\d+(\.\d+)?$/.test(text)) return null;
  const [whole, fraction = ""] = text.split(".");
  const scaled = `${whole}${fraction.padEnd(RATE_SCALE, "0").slice(0, RATE_SCALE)}`;
  try {
    return BigInt(scaled);
  } catch {
    return null;
  }
}

/**
 * `credits × rate` redondeado half-up a 4 decimales.
 * Devuelve el string listo para `numeric(14,4)`, o `null` si la tasa no sirve
 * (nunca inventa un costo: la variante se omite del espejo hasta tener tasa).
 */
export function creditsToUsd(
  credits: number | string | null | undefined,
  rate: string | number | null | undefined,
): string | null {
  if (credits === null || credits === undefined) return null;
  const creditsText = String(credits).trim();
  if (!/^\d+$/.test(creditsText)) return null;
  const rateScaled = parseRate(rate);
  if (rateScaled === null || rateScaled <= BigInt(0)) return null;

  const scaledProduct = BigInt(creditsText) * rateScaled; // escala 10^6
  // Bajar de 10^6 a 10^4 = dividir por 100, half-up.
  const divisor = BigInt(10) ** BigInt(RATE_SCALE - COST_DECIMALS);
  let quotient = scaledProduct / divisor;
  const remainder = scaledProduct % divisor;
  if (remainder * BigInt(2) >= divisor) quotient += BigInt(1);

  const text = quotient.toString().padStart(COST_DECIMALS + 1, "0");
  const whole = text.slice(0, -COST_DECIMALS);
  const fraction = text.slice(-COST_DECIMALS);
  return `${whole}.${fraction}`;
}
