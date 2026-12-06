export const UNAUTHENTICATED = "UNAUTHENTICATED";
export const FORBIDDEN = "FORBIDDEN";
export const RATE_LIMITED = "RATE_LIMITED";
export const INVALID_CREDENTIALS = "INVALID_CREDENTIALS";
export const VALIDATION_FAILED = "VALIDATION_FAILED";
export const PRICE_CURRENCY_INVALID = "PRICE_CURRENCY_INVALID";
export const FX_RATE_MISSING = "FX_RATE_MISSING";
export const VARIANT_PRICE_INCOMPLETE = "VARIANT_PRICE_INCOMPLETE";
export const PRICE_BELOW_COST = "PRICE_BELOW_COST";
export const PRICE_MODE_INVALID = "PRICE_MODE_INVALID";
export const VARIANT_NOT_FOUND = "VARIANT_NOT_FOUND";
export const PRODUCT_NOT_FOUND = "PRODUCT_NOT_FOUND";
export const CATEGORY_NOT_FOUND = "CATEGORY_NOT_FOUND";
export const CATALOG_UNAVAILABLE = "CATALOG_UNAVAILABLE";
export const CATALOG_CONFLICT = "CATALOG_CONFLICT";
export const VARIANT_POLICY_VIOLATION = "VARIANT_POLICY_VIOLATION";
export const INPUT_SCHEMA_INVALID = "INPUT_SCHEMA_INVALID";
export const CAPTCHA_FAILED = "CAPTCHA_FAILED";
export const CURRENCY_METHOD_MISMATCH = "CURRENCY_METHOD_MISMATCH";

export const ERROR_HTTP_STATUS: Record<string, number> = {
  [UNAUTHENTICATED]: 401,
  [FORBIDDEN]: 403,
  [RATE_LIMITED]: 429,
  [INVALID_CREDENTIALS]: 401,
  [VALIDATION_FAILED]: 422,
  [PRICE_CURRENCY_INVALID]: 422,
  [PRICE_MODE_INVALID]: 422,
  [VARIANT_PRICE_INCOMPLETE]: 422,
  [PRICE_BELOW_COST]: 422,
  // spec/catalogo: sin tipo de cambio es falla de configuración del servidor, no input inválido.
  [FX_RATE_MISSING]: 503,
  [VARIANT_NOT_FOUND]: 404,
  [PRODUCT_NOT_FOUND]: 404,
  [CATEGORY_NOT_FOUND]: 404,
  [CATALOG_UNAVAILABLE]: 503,
  [CATALOG_CONFLICT]: 409,
  [VARIANT_POLICY_VIOLATION]: 422,
  [INPUT_SCHEMA_INVALID]: 422,
  [CAPTCHA_FAILED]: 422,
  [CURRENCY_METHOD_MISMATCH]: 422,
  CONFIG_MISSING: 500,
};

export type AccesoError = {
  code: string;
  title?: string;
  detail?: string;
  correlationId: string;
  fields?: Record<string, string[]>;
  retryAfterSec?: number;
};

const DEFAULT_TITLES: Record<string, string> = {
  [UNAUTHENTICATED]: "No autenticado",
  [FORBIDDEN]: "Sin permiso",
  [RATE_LIMITED]: "Demasiadas solicitudes",
  [INVALID_CREDENTIALS]: "Credenciales inválidas",
  [VALIDATION_FAILED]: "Validación fallida",
  [PRICE_CURRENCY_INVALID]: "Moneda no soportada",
  [PRICE_MODE_INVALID]: "Modo de precio inválido",
  [VARIANT_PRICE_INCOMPLETE]: "Precio de la variante incompleto",
  [PRICE_BELOW_COST]: "Precio por debajo del costo",
  [FX_RATE_MISSING]: "Tipo de cambio no disponible",
  [VARIANT_NOT_FOUND]: "Variante no disponible",
  [PRODUCT_NOT_FOUND]: "Producto no disponible",
  [CATEGORY_NOT_FOUND]: "Categoría no disponible",
  [CATALOG_UNAVAILABLE]: "Catálogo no disponible",
  [CATALOG_CONFLICT]: "Conflicto con el estado actual del catálogo",
  [VARIANT_POLICY_VIOLATION]: "Cambio no permitido sobre la variante",
  [INPUT_SCHEMA_INVALID]: "Esquema de campos inválido",
  [CAPTCHA_FAILED]: "Verificación anti-bot fallida",
  [CURRENCY_METHOD_MISMATCH]: "Método de pago no válido para la moneda",
  CONFIG_MISSING: "Configuración incompleta",
};

export function defaultTitleForCode(code: string): string {
  return DEFAULT_TITLES[code] ?? "Error";
}
