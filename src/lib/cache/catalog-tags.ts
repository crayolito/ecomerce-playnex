/**
 * Tags de invalidación del catálogo (spec/catalogo → Caché).
 * Ningún importe se guarda con `'use cache'`: estos tags existen para que un write del admin
 * invalide también el router cache del cliente y cualquier shell que el día de mañana los use.
 */
export const CATALOG_PRICE_TAG = "catalog:price";
export const CATALOG_FX_TAG = "catalog:fx";

export type CatalogInvalidationKind = "price" | "fx";

/** Un cambio de tipo de cambio mueve todo precio derivado: invalida `fx` y `price`. */
export function tagsForInvalidation(kind: CatalogInvalidationKind): readonly string[] {
  return kind === "fx" ? [CATALOG_FX_TAG, CATALOG_PRICE_TAG] : [CATALOG_PRICE_TAG];
}
