/**
 * Formatea centavos enteros USD a valor facial de giftcard ($X.XX).
 */
export function formatUsdFace(centavos: number): string {
  if (!Number.isInteger(centavos) || centavos < 0) {
    throw new Error("formatUsdFace: centavos debe ser un entero >= 0");
  }

  const whole = Math.trunc(centavos / 100);
  const fraction = Math.abs(centavos % 100);
  const fractionPad = fraction < 10 ? `0${fraction}` : String(fraction);

  return `$${whole}.${fractionPad}`;
}
