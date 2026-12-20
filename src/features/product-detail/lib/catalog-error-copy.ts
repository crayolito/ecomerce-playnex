/**
 * Catálogo central code → copy (error-contract, extremo 2): el servidor manda el `code`, el texto es del cliente.
 * Un code desconocido cae al genérico y nunca se muestra crudo.
 */
const PRICE_COPY: Record<string, string> = {
  VARIANT_PRICE_INCOMPLETE: "Precio no disponible",
  FX_RATE_MISSING: "Precio no disponible por ahora",
  PRICE_BELOW_COST: "Precio no disponible",
  PRICE_MODE_INVALID: "Precio no disponible",
  PRICE_CURRENCY_INVALID: "Moneda no disponible",
  VARIANT_NOT_FOUND: "Variante no disponible",
  INPUT_SCHEMA_INVALID: "Variante no disponible",
};

const PRICE_COPY_FALLBACK = "Precio no disponible";

export function priceErrorCopy(code: string | null | undefined): string {
  return (code && PRICE_COPY[code]) || PRICE_COPY_FALLBACK;
}

const CATALOG_COPY: Record<string, string> = {
  CATALOG_UNAVAILABLE: "No pudimos cargar el catálogo. Prueba de nuevo en unos minutos.",
  PRODUCT_NOT_FOUND: "Este producto no está disponible.",
  CATEGORY_NOT_FOUND: "Esta categoría no está disponible.",
};

const CATALOG_COPY_FALLBACK = "No pudimos cargar el catálogo. Prueba de nuevo en unos minutos.";

export function catalogErrorCopy(code: string | null | undefined): string {
  return (code && CATALOG_COPY[code]) || CATALOG_COPY_FALLBACK;
}
