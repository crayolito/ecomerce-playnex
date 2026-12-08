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
export const IDEMPOTENCY_CONFLICT = "IDEMPOTENCY_CONFLICT";
export const VARIANT_UNAVAILABLE = "VARIANT_UNAVAILABLE";
export const INSUFFICIENT_STOCK = "INSUFFICIENT_STOCK";
export const INPUT_DATA_INVALID = "INPUT_DATA_INVALID";
export const GUEST_EMAIL_MISMATCH = "GUEST_EMAIL_MISMATCH";
export const WALLET_NOT_FOR_GUEST = "WALLET_NOT_FOR_GUEST";
export const EMAIL_NOT_VERIFIED = "EMAIL_NOT_VERIFIED";
export const ORDER_NOT_FOUND = "ORDER_NOT_FOUND";
export const START_PAYMENT_FAILED = "START_PAYMENT_FAILED";
export const PAYMENT_METHOD_DISABLED = "PAYMENT_METHOD_DISABLED";
export const AMOUNT_MISMATCH = "AMOUNT_MISMATCH";
export const ORDER_NOT_PAYABLE = "ORDER_NOT_PAYABLE";
export const WALLET_CURRENCY = "WALLET_CURRENCY";
export const REFUND_ALREADY_DONE = "REFUND_ALREADY_DONE";
export const INSUFFICIENT_WALLET = "INSUFFICIENT_WALLET";
export const FRAUD_SETTINGS_INVALID = "FRAUD_SETTINGS_INVALID";
export const FRAUD_NOT_IN_HOLD = "FRAUD_NOT_IN_HOLD";
export const FRAUD_ALREADY_RESOLVED = "FRAUD_ALREADY_RESOLVED";
export const FRAUD_REASON_REQUIRED = "FRAUD_REASON_REQUIRED";
export const ACCESS_NOT_ALLOWED = "ACCESS_NOT_ALLOWED";
export const FRAUD_LIST_ENTRY_NOT_FOUND = "FRAUD_LIST_ENTRY_NOT_FOUND";
export const TOKEN_INVALID = "TOKEN_INVALID";
export const PASSWORD_POLICY_VIOLATION = "PASSWORD_POLICY_VIOLATION";
export const CURRENT_PASSWORD_INVALID = "CURRENT_PASSWORD_INVALID";
export const RESOURCE_NOT_FOUND = "RESOURCE_NOT_FOUND";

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
  [IDEMPOTENCY_CONFLICT]: 409,
  [VARIANT_UNAVAILABLE]: 409,
  [INSUFFICIENT_STOCK]: 409,
  [INPUT_DATA_INVALID]: 422,
  [GUEST_EMAIL_MISMATCH]: 422,
  [WALLET_NOT_FOR_GUEST]: 422,
  [EMAIL_NOT_VERIFIED]: 403,
  [ORDER_NOT_FOUND]: 404,
  [START_PAYMENT_FAILED]: 502,
  [PAYMENT_METHOD_DISABLED]: 422,
  [AMOUNT_MISMATCH]: 422,
  [ORDER_NOT_PAYABLE]: 409,
  [WALLET_CURRENCY]: 422,
  [REFUND_ALREADY_DONE]: 409,
  [INSUFFICIENT_WALLET]: 409,
  [FRAUD_SETTINGS_INVALID]: 422,
  [FRAUD_NOT_IN_HOLD]: 409,
  [FRAUD_ALREADY_RESOLVED]: 409,
  [FRAUD_REASON_REQUIRED]: 422,
  [ACCESS_NOT_ALLOWED]: 403,
  [FRAUD_LIST_ENTRY_NOT_FOUND]: 404,
  [TOKEN_INVALID]: 422,
  [PASSWORD_POLICY_VIOLATION]: 422,
  [CURRENT_PASSWORD_INVALID]: 422,
  [RESOURCE_NOT_FOUND]: 404,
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
  [IDEMPOTENCY_CONFLICT]: "Clave de idempotencia en conflicto",
  [VARIANT_UNAVAILABLE]: "Variante no disponible",
  [INSUFFICIENT_STOCK]: "Stock insuficiente",
  [INPUT_DATA_INVALID]: "Datos de entrada inválidos",
  [GUEST_EMAIL_MISMATCH]: "Email de invitado no coincide",
  [WALLET_NOT_FOR_GUEST]: "Billetera no disponible para invitados",
  [EMAIL_NOT_VERIFIED]: "Email no verificado",
  [ORDER_NOT_FOUND]: "Pedido no encontrado",
  [START_PAYMENT_FAILED]: "No se pudo iniciar el pago",
  [PAYMENT_METHOD_DISABLED]: "Método de pago no disponible",
  [AMOUNT_MISMATCH]: "El monto no coincide",
  [ORDER_NOT_PAYABLE]: "El pedido no admite pago",
  [WALLET_CURRENCY]: "Billetera solo en BOB",
  [REFUND_ALREADY_DONE]: "Reembolso ya procesado",
  [INSUFFICIENT_WALLET]: "Saldo insuficiente",
  [FRAUD_SETTINGS_INVALID]: "Configuración antifraude inválida",
  [FRAUD_NOT_IN_HOLD]: "El pedido no está en revisión",
  [FRAUD_ALREADY_RESOLVED]: "Revisión antifraude ya resuelta",
  [FRAUD_REASON_REQUIRED]: "Motivo requerido",
  [ACCESS_NOT_ALLOWED]: "Acceso no permitido",
  [FRAUD_LIST_ENTRY_NOT_FOUND]: "Entrada de lista no encontrada",
  [TOKEN_INVALID]: "Enlace inválido o vencido",
  [PASSWORD_POLICY_VIOLATION]: "Contraseña fuera de política",
  [CURRENT_PASSWORD_INVALID]: "Contraseña actual incorrecta",
  [RESOURCE_NOT_FOUND]: "Recurso no encontrado",
  CONFIG_MISSING: "Configuración incompleta",
};

export function defaultTitleForCode(code: string): string {
  return DEFAULT_TITLES[code] ?? "Error";
}
