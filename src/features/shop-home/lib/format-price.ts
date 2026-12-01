import type { Price } from "../../../../data/shop-home.types";

/**
 * Formatea centavos enteros a string de display.
 * No usa aritmética float como fuente de verdad del monto.
 */
export function formatPrice(price: Price): string {
  const { amountCents, kind, currency } = price;
  if (!Number.isInteger(amountCents) || amountCents < 0) {
    throw new Error("formatPrice: amountCents debe ser un entero >= 0");
  }

  const whole = Math.trunc(amountCents / 100);
  const fraction = Math.abs(amountCents % 100);
  const fractionPad =
    fraction < 10 ? `0${fraction}` : String(fraction);

  const amount = `${whole}.${fractionPad}`;
  const prefix = kind === "desde" ? "Desde " : "";
  return `${prefix}${currency} ${amount}`;
}
