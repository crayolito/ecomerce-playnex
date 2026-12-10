import type { Variant } from "../../../../data/product-detail.types";
import { formatCents, formatMoney } from "../../../lib/currency/money";
import type { StoreCurrency } from "../../../lib/currency/store-currency";

/**
 * Display de centavos enteros. La moneda es OBLIGATORIA: un default convertiría el
 * importe de un método BOB en USD en pantalla (AC-SF-23).
 */
export function formatVariantPrice(
  precioCentavos: number,
  currency: StoreCurrency,
): string {
  return formatCents(precioCentavos, currency);
}

/** Variante de catálogo: usa la moneda del propio DTO; sin precio resuelto no hay importe. */
export function formatVariant(variant: Variant): string | null {
  return variant.price ? formatMoney(variant.price.amount, variant.price.currency) : null;
}
