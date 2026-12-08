import type { Variant } from "../../../../data/product-detail.types";
import { formatCents, formatMoney } from "../../../lib/currency/money";
import type { StoreCurrency } from "../../../lib/currency/store-currency";

/**
 * Display de centavos enteros (carrito, checkout y admin siguen en centavos USD de fixture).
 * La moneda llega por parámetro; el default conserva el comportamiento previo de esos consumidores.
 */
export function formatVariantPrice(
  precioCentavos: number,
  currency: StoreCurrency = "USD",
): string {
  return formatCents(precioCentavos, currency);
}

/** Variante de catálogo: usa la moneda del propio DTO; sin precio resuelto no hay importe. */
export function formatVariant(variant: Variant): string | null {
  return variant.price ? formatMoney(variant.price.amount, variant.price.currency) : null;
}
