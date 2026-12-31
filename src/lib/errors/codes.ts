export const UNAUTHENTICATED = "UNAUTHENTICATED";
export const CONFIG_MISSING = "CONFIG_MISSING";
export const INTERNAL_ERROR = "INTERNAL_ERROR";
export const FORBIDDEN = "FORBIDDEN";
export const RATE_LIMITED = "RATE_LIMITED";
export const INVALID_CREDENTIALS = "INVALID_CREDENTIALS";
export const VALIDATION_FAILED = "VALIDATION_FAILED";
export const PRICE_CURRENCY_INVALID = "PRICE_CURRENCY_INVALID";
export const FX_RATE_MISSING = "FX_RATE_MISSING";
export const VARIANT_PRICE_INCOMPLETE = "VARIANT_PRICE_INCOMPLETE";
export const PRICE_BELOW_COST = "PRICE_BELOW_COST";
export const PRICE_MARGIN_AT_RISK = "PRICE_MARGIN_AT_RISK";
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
// Recarga de billetera con Binance (recarga-billetera-binance S3/S7)
export const WALLET_TOPUP_INVALID_AMOUNT = "WALLET_TOPUP_INVALID_AMOUNT";
export const WALLET_TOPUP_DAILY_LIMIT = "WALLET_TOPUP_DAILY_LIMIT";
export const WALLET_TOPUP_REVIEW_PENDING = "WALLET_TOPUP_REVIEW_PENDING";
export const WALLET_TOPUP_NOT_FOUND = "WALLET_TOPUP_NOT_FOUND";
export const FRAUD_SETTINGS_INVALID = "FRAUD_SETTINGS_INVALID";
export const FRAUD_NOT_IN_HOLD = "FRAUD_NOT_IN_HOLD";
export const FRAUD_ALREADY_RESOLVED = "FRAUD_ALREADY_RESOLVED";
export const FRAUD_REASON_REQUIRED = "FRAUD_REASON_REQUIRED";
export const ACCESS_NOT_ALLOWED = "ACCESS_NOT_ALLOWED";
export const FRAUD_LIST_ENTRY_NOT_FOUND = "FRAUD_LIST_ENTRY_NOT_FOUND";
export const SETTINGS_INVALID = "SETTINGS_INVALID";
export const TOKEN_INVALID = "TOKEN_INVALID";
export const PASSWORD_POLICY_VIOLATION = "PASSWORD_POLICY_VIOLATION";
export const CURRENT_PASSWORD_INVALID = "CURRENT_PASSWORD_INVALID";
export const RESOURCE_NOT_FOUND = "RESOURCE_NOT_FOUND";
// Google login (specs/google-login). `OAUTH_FAILED` es genérico a propósito:
// no enumera si la cuenta existe, si está suspendida o si el subject es ajeno.
export const OAUTH_FAILED = "OAUTH_FAILED";
export const GOOGLE_EMAIL_NOT_VERIFIED = "GOOGLE_EMAIL_NOT_VERIFIED";
export const GOOGLE_EMAIL_MISMATCH = "GOOGLE_EMAIL_MISMATCH";
export const LAST_AUTH_METHOD = "LAST_AUTH_METHOD";
export const PASSWORD_NOT_SET = "PASSWORD_NOT_SET";

// Entrega (fulfillment)
export const KEYRING_INVALID = "KEYRING_INVALID";
export const INTERNAL_TICK_UNAUTHORIZED = "INTERNAL_TICK_UNAUTHORIZED";
/** `CRON_SECRET` ausente en el servidor: misconfig, no token inválido (D-5). */
export const INTERNAL_TICK_NOT_CONFIGURED = "INTERNAL_TICK_NOT_CONFIGURED";
export const ORDER_ACCESS_DENIED = "ORDER_ACCESS_DENIED";
export const DELIVERY_ITEM_NOT_MANUAL = "DELIVERY_ITEM_NOT_MANUAL";
export const DELIVERY_ALREADY_DONE = "DELIVERY_ALREADY_DONE";
export const DELIVERY_CONTENT_INVALID = "DELIVERY_CONTENT_INVALID";
export const DELIVERY_RETRY_NOT_ALLOWED = "DELIVERY_RETRY_NOT_ALLOWED";
export const STOCK_UNITS_RELEASE_NOT_ALLOWED = "STOCK_UNITS_RELEASE_NOT_ALLOWED";

// Admin — inventario de stock propio (specs/admin §8)
export const STOCK_VARIANT_NOT_OWN_STOCK = "STOCK_VARIANT_NOT_OWN_STOCK";
export const STOCK_IMPORT_TOO_LARGE = "STOCK_IMPORT_TOO_LARGE";
export const STOCK_IMPORT_INVALID = "STOCK_IMPORT_INVALID";
export const STOCK_UNIT_NOT_FOUND = "STOCK_UNIT_NOT_FOUND";
export const STOCK_UNIT_NOT_VOIDABLE = "STOCK_UNIT_NOT_VOIDABLE";
export const STOCK_VOID_REASON_REQUIRED = "STOCK_VOID_REASON_REQUIRED";
export const PROVIDER_ACCOUNT_NOT_FOUND = "PROVIDER_ACCOUNT_NOT_FOUND";
export const PROVIDER_PORT_UNAVAILABLE = "PROVIDER_PORT_UNAVAILABLE";
export const PROVIDER_FULFILLMENT_FAILED = "PROVIDER_FULFILLMENT_FAILED";
// Admin — proveedores (specs/admin-proveedores): import/publicación contra la validación vigente.
export const PROVIDER_PRODUCT_INVALID = "PROVIDER_PRODUCT_INVALID";
export const PROVIDER_SYNC_COOLDOWN = "PROVIDER_SYNC_COOLDOWN";
export const PROVIDER_SYNC_RATE_LIMITED = "PROVIDER_SYNC_RATE_LIMITED";
export const PROVIDER_DISABLED = "PROVIDER_DISABLED";

// Chat / solicitudes (acciones tipadas)
export const CHAT_CONVERSATION_NOT_FOUND = "CHAT_CONVERSATION_NOT_FOUND";
export const CHAT_NOT_PARTICIPANT = "CHAT_NOT_PARTICIPANT";
export const CHAT_CONVERSATION_CLOSED = "CHAT_CONVERSATION_CLOSED";
export const CHAT_TOPIC_INVALID = "CHAT_TOPIC_INVALID";
export const CHAT_ORDER_ACCESS_DENIED = "CHAT_ORDER_ACCESS_DENIED";
export const CHAT_GENERAL_REQUIRES_SESSION = "CHAT_GENERAL_REQUIRES_SESSION";
export const CHAT_RATE_LIMITED = "CHAT_RATE_LIMITED";
export const CHAT_NOTE_INVALID = "CHAT_NOTE_INVALID";
export const CHAT_CLOSE_NOT_ALLOWED = "CHAT_CLOSE_NOT_ALLOWED";
export const CHAT_CLOSE_ADMIN_ONLY = "CHAT_CLOSE_ADMIN_ONLY";
export const CHAT_IMAGE_INVALID = "CHAT_IMAGE_INVALID";
export const DELIVERY_DRAFT_INVALID = "DELIVERY_DRAFT_INVALID";
export const DELIVERY_DRAFT_MISSING = "DELIVERY_DRAFT_MISSING";
export const REFUND_REQUEST_INVALID = "REFUND_REQUEST_INVALID";

// Reembolsos por ítem (specs/pagos-reembolsos): ciclo de vida de la solicitud.
export const REFUND_NOT_FOUND = "REFUND_NOT_FOUND";
export const REFUND_ITEM_NOT_IN_ORDER = "REFUND_ITEM_NOT_IN_ORDER";
export const REFUND_ITEM_ALREADY_ACTIVE = "REFUND_ITEM_ALREADY_ACTIVE";
export const REFUND_EXCEEDS_ITEM_PAID = "REFUND_EXCEEDS_ITEM_PAID";
export const REFUND_ORDER_NOT_RELEASED = "REFUND_ORDER_NOT_RELEASED";
export const REFUND_ALREADY_PROCESSED = "REFUND_ALREADY_PROCESSED";
export const REFUND_ACTION_NOT_ALLOWED = "REFUND_ACTION_NOT_ALLOWED";
export const REFUND_REJECT_REASON_REQUIRED = "REFUND_REJECT_REASON_REQUIRED";
export const REFUND_STATE_UNSUPPORTED = "REFUND_STATE_UNSUPPORTED";

// Admin — moderación de clientes (specs/admin-core §7.2)
export const USER_NOT_FOUND = "USER_NOT_FOUND";
export const USER_ACTION_NOT_ALLOWED = "USER_ACTION_NOT_ALLOWED";
export const RESELLER_STATE_INVALID = "RESELLER_STATE_INVALID";

// Correo transaccional (specs/plantillas-correo): plantilla corrupta y SMTP.
export const TEMPLATE_INVALID = "TEMPLATE_INVALID";
export const SMTP_CONFIG_MISSING = "SMTP_CONFIG_MISSING";
export const SMTP_SEND_FAILED = "SMTP_SEND_FAILED";

// Pagos — conciliación de pagos tardíos (specs/pagos-pago-tardio)
export const LATE_PAYMENT_ALREADY_RESOLVED = "LATE_PAYMENT_ALREADY_RESOLVED";

// Admin — plantillas de correo (specs/plantillas-correo §2.6)
export const TEMPLATE_CONFLICT = "TEMPLATE_CONFLICT";
export const SMTP_NOT_CONFIGURED = "SMTP_NOT_CONFIGURED";

// Páginas HTML administrables + descripción de producto (specs/paginas-html D19)
export const PAGE_CONFLICT = "PAGE_CONFLICT";
export const PAGE_SLUG_TAKEN = "PAGE_SLUG_TAKEN";
export const PAGE_SLUG_RESERVED = "PAGE_SLUG_RESERVED";
export const PAGE_SLUG_IMMUTABLE = "PAGE_SLUG_IMMUTABLE";
export const CONTENT_HTML_TOO_LARGE = "CONTENT_HTML_TOO_LARGE";
export const PAGE_NOT_FOUND = "PAGE_NOT_FOUND";
export const PAGE_NOT_PUBLISHED = "PAGE_NOT_PUBLISHED";
export const IMAGE_UPLOAD_NOT_CONFIGURED = "IMAGE_UPLOAD_NOT_CONFIGURED";
export const IMAGE_TYPE_NOT_ALLOWED = "IMAGE_TYPE_NOT_ALLOWED";
export const IMAGE_TOO_LARGE = "IMAGE_TOO_LARGE";
export const IMAGE_DOWNLOAD_FAILED = "IMAGE_DOWNLOAD_FAILED";

// Home editable (specs/home-editable): dominio del CMS de home.
export const HOME_INVALID = "HOME_INVALID";
export const HOME_CONFLICT = "HOME_CONFLICT";
export const HOME_VERSION_NOT_FOUND = "HOME_VERSION_NOT_FOUND";
export const HOME_UPLOAD_UNAVAILABLE = "HOME_UPLOAD_UNAVAILABLE";
export const HOME_IMAGE_INVALID = "HOME_IMAGE_INVALID";
export const HOME_PROMO_LIMIT = "HOME_PROMO_LIMIT";

// Tema del sitio (specs/tema-sitio D7)
export const THEME_INVALID = "THEME_INVALID";
export const THEME_CONTRAST_FAILED = "THEME_CONTRAST_FAILED";
export const THEME_CONFLICT = "THEME_CONFLICT";
export const THEME_VERSION_NOT_FOUND = "THEME_VERSION_NOT_FOUND";
// Configuración de pagos desde admin (specs/pagos-config-admin)
export const PAYMENT_CREDENTIAL_INVALID = "PAYMENT_CREDENTIAL_INVALID";
export const PAYMENT_CONFIG_UNAVAILABLE = "PAYMENT_CONFIG_UNAVAILABLE";
export const PAYMENT_CONFIG_CONFLICT = "PAYMENT_CONFIG_CONFLICT";
export const PAYMENT_QR_INVALID = "PAYMENT_QR_INVALID";
export const PAYMENT_QR_NOT_FOUND = "PAYMENT_QR_NOT_FOUND";
export const PAYMENT_ALERT_NOT_CONFIGURED = "PAYMENT_ALERT_NOT_CONFIGURED";
export const REAUTH_REQUIRED = "REAUTH_REQUIRED";
export const REAUTH_EXPIRED = "REAUTH_EXPIRED";
export const REAUTH_FAILED = "REAUTH_FAILED";
export const REAUTH_LOCKED = "REAUTH_LOCKED";

export const ERROR_HTTP_STATUS: Record<string, number> = {
  [UNAUTHENTICATED]: 401,
  [INTERNAL_ERROR]: 500,
  [FORBIDDEN]: 403,
  [RATE_LIMITED]: 429,
  [INVALID_CREDENTIALS]: 401,
  [VALIDATION_FAILED]: 422,
  [PRICE_CURRENCY_INVALID]: 422,
  [PRICE_MODE_INVALID]: 422,
  [VARIANT_PRICE_INCOMPLETE]: 422,
  [PRICE_BELOW_COST]: 422,
  [PRICE_MARGIN_AT_RISK]: 422,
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
  [WALLET_TOPUP_INVALID_AMOUNT]: 422,
  [WALLET_TOPUP_DAILY_LIMIT]: 422,
  [WALLET_TOPUP_REVIEW_PENDING]: 409,
  [WALLET_TOPUP_NOT_FOUND]: 404,
  [FRAUD_SETTINGS_INVALID]: 422,
  [FRAUD_NOT_IN_HOLD]: 409,
  [FRAUD_ALREADY_RESOLVED]: 409,
  [FRAUD_REASON_REQUIRED]: 422,
  [ACCESS_NOT_ALLOWED]: 403,
  [FRAUD_LIST_ENTRY_NOT_FOUND]: 404,
  [SETTINGS_INVALID]: 422,
  [KEYRING_INVALID]: 500,
  [INTERNAL_TICK_UNAUTHORIZED]: 401,
  [INTERNAL_TICK_NOT_CONFIGURED]: 503,
  [ORDER_ACCESS_DENIED]: 403,
  [DELIVERY_ITEM_NOT_MANUAL]: 422,
  [DELIVERY_ALREADY_DONE]: 409,
  [DELIVERY_CONTENT_INVALID]: 422,
  [DELIVERY_RETRY_NOT_ALLOWED]: 409,
  [STOCK_UNITS_RELEASE_NOT_ALLOWED]: 409,
  [STOCK_VARIANT_NOT_OWN_STOCK]: 422,
  [STOCK_IMPORT_TOO_LARGE]: 422,
  [STOCK_IMPORT_INVALID]: 422,
  [STOCK_UNIT_NOT_FOUND]: 404,
  [STOCK_UNIT_NOT_VOIDABLE]: 409,
  [STOCK_VOID_REASON_REQUIRED]: 422,
  [PROVIDER_ACCOUNT_NOT_FOUND]: 404,
  [PROVIDER_PORT_UNAVAILABLE]: 503,
  [PROVIDER_FULFILLMENT_FAILED]: 502,
  [PROVIDER_PRODUCT_INVALID]: 422,
  [PROVIDER_SYNC_COOLDOWN]: 429,
  [PROVIDER_SYNC_RATE_LIMITED]: 429,
  [PROVIDER_DISABLED]: 409,
  [CHAT_CONVERSATION_NOT_FOUND]: 404,
  [CHAT_NOT_PARTICIPANT]: 403,
  [CHAT_CONVERSATION_CLOSED]: 409,
  [CHAT_TOPIC_INVALID]: 422,
  [CHAT_ORDER_ACCESS_DENIED]: 403,
  [CHAT_GENERAL_REQUIRES_SESSION]: 401,
  [CHAT_RATE_LIMITED]: 429,
  [CHAT_NOTE_INVALID]: 422,
  [CHAT_CLOSE_NOT_ALLOWED]: 409,
  [CHAT_CLOSE_ADMIN_ONLY]: 403,
  [CHAT_IMAGE_INVALID]: 422,
  [DELIVERY_DRAFT_INVALID]: 422,
  [DELIVERY_DRAFT_MISSING]: 409,
  [REFUND_REQUEST_INVALID]: 422,
  [REFUND_NOT_FOUND]: 404,
  [REFUND_ITEM_NOT_IN_ORDER]: 404,
  [REFUND_ITEM_ALREADY_ACTIVE]: 409,
  [REFUND_EXCEEDS_ITEM_PAID]: 409,
  [REFUND_ORDER_NOT_RELEASED]: 409,
  [REFUND_ALREADY_PROCESSED]: 409,
  [REFUND_ACTION_NOT_ALLOWED]: 409,
  [REFUND_REJECT_REASON_REQUIRED]: 422,
  [REFUND_STATE_UNSUPPORTED]: 422,
  [TEMPLATE_INVALID]: 422,
  [SMTP_CONFIG_MISSING]: 500,
  [SMTP_SEND_FAILED]: 502,
  [TEMPLATE_CONFLICT]: 409,
  [LATE_PAYMENT_ALREADY_RESOLVED]: 409,
  [SMTP_NOT_CONFIGURED]: 503,
  [TOKEN_INVALID]: 422,
  [PASSWORD_POLICY_VIOLATION]: 422,
  [CURRENT_PASSWORD_INVALID]: 422,
  [RESOURCE_NOT_FOUND]: 404,
  [OAUTH_FAILED]: 401,
  [GOOGLE_EMAIL_NOT_VERIFIED]: 403,
  [GOOGLE_EMAIL_MISMATCH]: 409,
  [LAST_AUTH_METHOD]: 409,
  [PASSWORD_NOT_SET]: 422,
  [USER_NOT_FOUND]: 404,
  [USER_ACTION_NOT_ALLOWED]: 403,
  [RESELLER_STATE_INVALID]: 409,
  [PAGE_CONFLICT]: 409,
  [PAGE_SLUG_TAKEN]: 409,
  [PAGE_SLUG_RESERVED]: 422,
  [PAGE_SLUG_IMMUTABLE]: 409,
  [CONTENT_HTML_TOO_LARGE]: 422,
  [PAGE_NOT_FOUND]: 404,
  [PAGE_NOT_PUBLISHED]: 409,
  [IMAGE_UPLOAD_NOT_CONFIGURED]: 503,
  [IMAGE_TYPE_NOT_ALLOWED]: 422,
  [IMAGE_TOO_LARGE]: 422,
  [IMAGE_DOWNLOAD_FAILED]: 422,
  [HOME_INVALID]: 422,
  [HOME_CONFLICT]: 409,
  [HOME_VERSION_NOT_FOUND]: 404,
  [HOME_UPLOAD_UNAVAILABLE]: 503,
  [HOME_IMAGE_INVALID]: 422,
  [HOME_PROMO_LIMIT]: 422,
  [THEME_INVALID]: 422,
  [THEME_CONTRAST_FAILED]: 422,
  [THEME_CONFLICT]: 409,
  [THEME_VERSION_NOT_FOUND]: 404,
  [PAYMENT_CREDENTIAL_INVALID]: 422,
  [PAYMENT_CONFIG_UNAVAILABLE]: 503,
  [PAYMENT_CONFIG_CONFLICT]: 409,
  [PAYMENT_QR_INVALID]: 422,
  [PAYMENT_QR_NOT_FOUND]: 404,
  [PAYMENT_ALERT_NOT_CONFIGURED]: 503,
  [REAUTH_REQUIRED]: 403,
  [REAUTH_EXPIRED]: 403,
  [REAUTH_FAILED]: 403,
  [REAUTH_LOCKED]: 429,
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
  [PRICE_MARGIN_AT_RISK]: "Precio por debajo del margen mínimo",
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
  [WALLET_CURRENCY]: "Billetera no disponible para esta moneda",
  [REFUND_ALREADY_DONE]: "Reembolso ya procesado",
  [INSUFFICIENT_WALLET]: "Saldo insuficiente",
  [WALLET_TOPUP_INVALID_AMOUNT]: "Monto de recarga inválido",
  [WALLET_TOPUP_DAILY_LIMIT]: "Límite diario de recarga alcanzado",
  [WALLET_TOPUP_REVIEW_PENDING]: "Tenés una recarga en revisión",
  [WALLET_TOPUP_NOT_FOUND]: "Recarga no encontrada",
  [FRAUD_SETTINGS_INVALID]: "Configuración antifraude inválida",
  [FRAUD_NOT_IN_HOLD]: "El pedido no está en revisión",
  [FRAUD_ALREADY_RESOLVED]: "Revisión antifraude ya resuelta",
  [FRAUD_REASON_REQUIRED]: "Motivo requerido",
  [ACCESS_NOT_ALLOWED]: "Acceso no permitido",
  [FRAUD_LIST_ENTRY_NOT_FOUND]: "Entrada de lista no encontrada",
  [SETTINGS_INVALID]: "Configuración inválida",
  [KEYRING_INVALID]: "Keyring de datos inválido",
  [INTERNAL_TICK_UNAUTHORIZED]: "Tick no autorizado",
  [INTERNAL_TICK_NOT_CONFIGURED]: "Tick interno sin configurar",
  [ORDER_ACCESS_DENIED]: "Acceso al pedido denegado",
  [DELIVERY_ITEM_NOT_MANUAL]: "El ítem no admite entrega manual",
  [DELIVERY_ALREADY_DONE]: "La entrega ya fue completada",
  [DELIVERY_CONTENT_INVALID]: "Contenido de entrega inválido",
  [DELIVERY_RETRY_NOT_ALLOWED]: "Reintento de entrega no permitido",
  [STOCK_UNITS_RELEASE_NOT_ALLOWED]: "No hay unidades reservadas para liberar",
  [STOCK_VARIANT_NOT_OWN_STOCK]: "La variante no usa stock propio",
  [STOCK_IMPORT_TOO_LARGE]: "El lote supera el máximo de filas",
  [STOCK_IMPORT_INVALID]: "Archivo de importación inválido",
  [STOCK_UNIT_NOT_FOUND]: "Unidad de stock no encontrada",
  [STOCK_UNIT_NOT_VOIDABLE]: "La unidad no se puede anular en su estado actual",
  [STOCK_VOID_REASON_REQUIRED]: "Motivo de anulación requerido",
  [PROVIDER_ACCOUNT_NOT_FOUND]: "Proveedor no encontrado",
  [PROVIDER_PORT_UNAVAILABLE]: "Proveedor no disponible",
  [PROVIDER_FULFILLMENT_FAILED]: "Entrega del proveedor fallida",
  [PROVIDER_PRODUCT_INVALID]: "El producto del proveedor no cumple el formato",
  [PROVIDER_SYNC_COOLDOWN]: "Espera unos minutos antes de volver a sincronizar",
  [PROVIDER_SYNC_RATE_LIMITED]: "Demasiados syncs forzados en la última hora",
  [PROVIDER_DISABLED]: "El proveedor está deshabilitado",
  [CHAT_CONVERSATION_NOT_FOUND]: "Solicitud no encontrada",
  [CHAT_NOT_PARTICIPANT]: "No participas de esta solicitud",
  [CHAT_CONVERSATION_CLOSED]: "La solicitud está cerrada",
  [CHAT_TOPIC_INVALID]: "Tema de solicitud inválido",
  [CHAT_ORDER_ACCESS_DENIED]: "Sin prueba de acceso al pedido",
  [CHAT_GENERAL_REQUIRES_SESSION]: "Necesitas iniciar sesión",
  [CHAT_RATE_LIMITED]: "Demasiadas solicitudes",
  [CHAT_NOTE_INVALID]: "Nota inválida",
  [CHAT_CLOSE_NOT_ALLOWED]: "Esta conversación se cierra automáticamente al completar la entrega",
  [CHAT_CLOSE_ADMIN_ONLY]: "Solo un administrador puede cerrar esta conversación",
  [CHAT_IMAGE_INVALID]: "La imagen adjunta no es válida",
  [DELIVERY_DRAFT_INVALID]: "Borrador de entrega inválido",
  [DELIVERY_DRAFT_MISSING]: "Falta enviar el mensaje de entrega antes de completar",
  [REFUND_REQUEST_INVALID]: "Solicitud de reembolso inválida",
  [REFUND_NOT_FOUND]: "Reembolso no encontrado",
  [REFUND_ITEM_NOT_IN_ORDER]: "Ítem no pertenece al pedido",
  [REFUND_ITEM_ALREADY_ACTIVE]: "Ya hay una solicitud activa para este ítem",
  [REFUND_EXCEEDS_ITEM_PAID]: "El monto supera lo pagado por el ítem",
  // Copy genérico: no menciona antifraude, retención, score ni revisión (AC-R-24).
  [REFUND_ORDER_NOT_RELEASED]: "Solicitud de reembolso no disponible",
  [REFUND_ALREADY_PROCESSED]: "Reembolso ya procesado",
  [REFUND_ACTION_NOT_ALLOWED]: "Acción no permitida para este reembolso",
  [REFUND_REJECT_REASON_REQUIRED]: "Motivo de rechazo requerido",
  [REFUND_STATE_UNSUPPORTED]: "Estado de reembolso no soportado",
  [TEMPLATE_INVALID]: "La plantilla del correo no es válida",
  [SMTP_CONFIG_MISSING]: "Correo transaccional sin configurar",
  [SMTP_SEND_FAILED]: "No se pudo enviar el correo",
  [TEMPLATE_CONFLICT]: "Otra persona guardó cambios en esta plantilla",
  [LATE_PAYMENT_ALREADY_RESOLVED]: "El pago tardío ya fue resuelto",
  [SMTP_NOT_CONFIGURED]: "El envío de correo no está configurado",
  [TOKEN_INVALID]: "Enlace inválido o vencido",
  [PASSWORD_POLICY_VIOLATION]: "Contraseña fuera de política",
  [CURRENT_PASSWORD_INVALID]: "Contraseña actual incorrecta",
  [RESOURCE_NOT_FOUND]: "Recurso no encontrado",
  [OAUTH_FAILED]: "No pudimos completar el ingreso con Google",
  [GOOGLE_EMAIL_NOT_VERIFIED]: "Tu correo de Google no está verificado",
  [GOOGLE_EMAIL_MISMATCH]: "El correo de Google no coincide con tu cuenta",
  [LAST_AUTH_METHOD]: "Es tu único método de acceso",
  [PASSWORD_NOT_SET]: "Tu cuenta usa Google y no tiene contraseña",
  [USER_NOT_FOUND]: "El usuario ya no existe",
  [USER_ACTION_NOT_ALLOWED]: "No puedes moderar a este usuario",
  [RESELLER_STATE_INVALID]: "El usuario no está en el estado requerido para esa acción",
  [PAGE_CONFLICT]: "La página cambió en otra sesión",
  [PAGE_SLUG_TAKEN]: "El slug ya está en uso",
  [PAGE_SLUG_RESERVED]: "El slug está reservado",
  [PAGE_SLUG_IMMUTABLE]: "El slug no se puede cambiar tras publicar",
  [CONTENT_HTML_TOO_LARGE]: "El HTML supera el tamaño máximo",
  [PAGE_NOT_FOUND]: "Página no encontrada",
  [PAGE_NOT_PUBLISHED]: "La página no está publicada",
  [IMAGE_UPLOAD_NOT_CONFIGURED]: "La subida de imágenes no está configurada",
  [IMAGE_TYPE_NOT_ALLOWED]: "Tipo de imagen no permitido",
  [IMAGE_TOO_LARGE]: "La imagen supera el tamaño máximo",
  [IMAGE_DOWNLOAD_FAILED]: "No se pudo descargar o procesar la imagen",
  [HOME_INVALID]: "El contenido del home no es válido",
  [HOME_CONFLICT]: "El borrador del home cambió en otra sesión",
  [HOME_VERSION_NOT_FOUND]: "Versión del home no encontrada",
  [HOME_UPLOAD_UNAVAILABLE]: "La subida de imágenes del home no está disponible",
  [HOME_IMAGE_INVALID]: "La imagen del home no es válida",
  [HOME_PROMO_LIMIT]: "Ya hay 12 ofertas destacadas en el home",
  [THEME_INVALID]: "El tema del sitio no es válido",
  [THEME_CONTRAST_FAILED]: "El tema no cumple el contraste mínimo",
  [THEME_CONFLICT]: "Otra persona cambió el tema del sitio",
  [THEME_VERSION_NOT_FOUND]: "Versión del tema no encontrada",
  [PAYMENT_CREDENTIAL_INVALID]: "Credencial de pago inválida",
  [PAYMENT_CONFIG_UNAVAILABLE]: "La configuración de pagos no está disponible",
  [PAYMENT_CONFIG_CONFLICT]: "Otra persona guardó cambios en la configuración de pagos",
  [PAYMENT_QR_INVALID]: "La imagen del QR de pago no es válida",
  [PAYMENT_QR_NOT_FOUND]: "Versión del QR de pago no encontrada",
  [PAYMENT_ALERT_NOT_CONFIGURED]: "Falta configurar el correo de soporte para avisar cambios de pagos",
  [REAUTH_REQUIRED]: "Necesitas confirmar tu contraseña para continuar",
  [REAUTH_EXPIRED]: "Tu confirmación de contraseña venció; vuelve a intentarlo",
  [REAUTH_FAILED]: "Contraseña incorrecta",
  [REAUTH_LOCKED]: "Demasiados intentos fallidos; espera antes de volver a intentar",
  CONFIG_MISSING: "Configuración incompleta",
  INTERNAL_ERROR: "Error interno",
};

export function defaultTitleForCode(code: string): string {
  return DEFAULT_TITLES[code] ?? "Error";
}
