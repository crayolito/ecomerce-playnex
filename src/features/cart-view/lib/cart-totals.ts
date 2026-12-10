import type { CartPromotion } from "../../../../data/cart-view.types";

/** Forma mínima para totales de display (mock y carrito real son asignables). */
export type CartTotalsItem = {
  precioUnitarioCentavos: number;
  cantidad: number;
  disponible: boolean;
};

export function lineTotalCentavos(item: CartTotalsItem): number {
  return item.precioUnitarioCentavos * item.cantidad;
}

export type CartTotalsInput = {
  items: CartTotalsItem[];
  promotion?: CartPromotion | null;
  serviceFeeCentavos?: number | null;
};

export type CartTotals = {
  subtotalCentavos: number;
  descuentoCentavos: number;
  feeCentavos: number;
  /** true solo si `serviceFeeCentavos` es number (mostrar línea). */
  showFee: boolean;
  /** true solo si promo activa y descuento > 0 (mostrar línea). */
  showDiscount: boolean;
  totalCentavos: number;
  availableCount: number;
};

/**
 * Aritmética de display del carrito (centavos enteros).
 * OOS no suman al subtotal; fee/descuento solo si aplica.
 */
export function computeCartTotals({
  items,
  promotion,
  serviceFeeCentavos,
}: CartTotalsInput): CartTotals {
  const available = items.filter((item) => item.disponible);
  const subtotalCentavos = available.reduce(
    (sum, item) => sum + lineTotalCentavos(item),
    0,
  );

  const showDiscount =
    promotion?.activa === true && promotion.descuentoCentavos > 0;
  const descuentoCentavos = showDiscount ? promotion.descuentoCentavos : 0;

  const showFee = typeof serviceFeeCentavos === "number";
  const feeCentavos = showFee ? serviceFeeCentavos : 0;

  const totalCentavos = subtotalCentavos - descuentoCentavos + feeCentavos;

  return {
    subtotalCentavos,
    descuentoCentavos,
    feeCentavos,
    showFee,
    showDiscount,
    totalCentavos,
    availableCount: available.length,
  };
}
