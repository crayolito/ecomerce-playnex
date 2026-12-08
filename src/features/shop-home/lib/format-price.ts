import type { Price } from "../../../../data/shop-home.types";
import { formatMoney } from "../../../lib/currency/money";

/**
 * Formatea el monto string del DTO con la moneda del propio DTO.
 * No convierte moneda ni usa float como fuente de verdad del monto.
 */
export function formatPrice(price: Price): string {
  const prefix = price.kind === "desde" ? "Desde " : "";
  return `${prefix}${formatMoney(price.amount, price.currency)}`;
}
