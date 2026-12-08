/**
 * LEGADO — solo caracterización (tests/catalogo/promotion-price.characterization.test.ts).
 * Retirado del camino de venta por spec/catalogo: la tienda muestra el importe del resolver
 * servidor (ResolvedUnitPrice) y no aplica descuentos de variante/fechas en el cliente.
 */
export type Promotion = {
  activa: boolean;
  porcentajeDescuento: number;
  etiqueta?: string;
};

/**
 * Precio efectivo en centavos tras promoción.
 * Si la promo no está activa, devuelve el precio de lista.
 * Aritmética entera: redondeo al centavo más cercano.
 */
export function effectiveUnitPriceCentavos(
  listPriceCentavos: number,
  promotion: Promotion | null | undefined,
): number {
  if (!Number.isInteger(listPriceCentavos) || listPriceCentavos < 0) {
    throw new Error("effectiveUnitPriceCentavos: listPriceCentavos inválido");
  }
  if (!promotion?.activa || promotion.porcentajeDescuento <= 0) {
    return listPriceCentavos;
  }
  const pct = Math.min(99, Math.max(0, Math.trunc(promotion.porcentajeDescuento)));
  return Math.round((listPriceCentavos * (100 - pct)) / 100);
}

export function isPromotionActive(
  promotion: Promotion | null | undefined,
): boolean {
  return Boolean(promotion?.activa && promotion.porcentajeDescuento > 0);
}
