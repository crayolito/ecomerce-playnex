import type { Variant } from "../../../../data/product-detail.types";
import { formatPrice } from "@/features/shop-home/lib/format-price";

/**
 * Adapta Variant → Price de shop-home y delega el formateo.
 * No reimplementa aritmética de display.
 */
export function formatVariantPrice(precioCentavos: number): string {
  return formatPrice({
    amountCents: precioCentavos,
    kind: "fijo",
    currency: "USD",
  });
}

export function formatVariant(variant: Variant): string {
  return formatVariantPrice(variant.precioCentavos);
}
