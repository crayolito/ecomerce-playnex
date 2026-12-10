import { amountToCents } from "../../../lib/currency/money";
import type { CartLine } from "./cart-state";

/**
 * Vista de una línea para los componentes del carrito (display).
 * Los montos ya vienen resueltos por el servidor en `display.unitPriceAmount`.
 */
export type CartItemView = {
  /** Clave estable de la línea (`lineKey`). */
  id: string;
  productId: string | null;
  nombre: string;
  categoria?: string;
  varianteNombre: string;
  imagenUrl: string;
  entregaInstantanea: boolean;
  /** Primer dato de entrega cargado (p. ej. email de la gift card), solo display. */
  requiredFieldValue?: string | null;
  cantidad: number;
  precioUnitarioCentavos: number;
  disponible: boolean;
};

export function lineUnitPriceCentavos(line: CartLine): number {
  try {
    return amountToCents(line.display.unitPriceAmount);
  } catch {
    return 0;
  }
}

export function toCartItemView(line: CartLine, id: string): CartItemView {
  const firstInput = Object.values(line.inputData).find(
    (value) => value.trim() !== "",
  );
  return {
    id,
    productId: line.display.productId,
    nombre: line.display.productTitle,
    varianteNombre: line.display.variantName,
    imagenUrl: line.display.imageUrl,
    // El estado del carrito no guarda tipo de entrega: no se inventa un badge.
    entregaInstantanea: false,
    requiredFieldValue: firstInput ?? null,
    cantidad: line.quantity,
    precioUnitarioCentavos: lineUnitPriceCentavos(line),
    // La disponibilidad real la decide el quote; el carrito no promete stock.
    disponible: true,
  };
}
