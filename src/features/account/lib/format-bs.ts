/**
 * Formatea centavos enteros a display en bolivianos (Bs).
 * No usa float como fuente de verdad del monto.
 */
export function formatBs(centavos: number): string {
  if (!Number.isInteger(centavos) || centavos < 0) {
    throw new Error("formatBs: centavos debe ser un entero >= 0");
  }

  const whole = Math.trunc(centavos / 100);
  const fraction = Math.abs(centavos % 100);
  const fractionPad = fraction < 10 ? `0${fraction}` : String(fraction);

  return `Bs ${whole}.${fractionPad}`;
}
