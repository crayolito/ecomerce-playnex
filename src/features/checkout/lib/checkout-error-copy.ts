/**
 * Catálogo de copy de errores de checkout/pagos (error-contract, extremo 2):
 * el servidor manda el `code`, el texto en español lo pone el cliente.
 * Un código desconocido cae al fallback y nunca se muestra el `detail` crudo.
 *
 * Cobertura exigida por AC-SF-24: 23 códigos del camino de venta + 3 de reembolso
 * por ítem (AC-SF-33) + fallback.
 */

export type CheckoutErrorSeverity = "inline" | "banner" | "page";

export type CheckoutErrorCopy = {
  title: string;
  action?: string;
  severity: CheckoutErrorSeverity;
};

export const CHECKOUT_ERROR_COPY: Record<string, CheckoutErrorCopy> = {
  UNAUTHENTICATED: {
    title: "Necesitás iniciar sesión",
    action: "Iniciá sesión o seguí como invitado",
    severity: "page",
  },
  VALIDATION_FAILED: {
    title: "Revisá los datos",
    action: "Corregí el campo marcado",
    severity: "inline",
  },
  INPUT_DATA_INVALID: {
    title: "Faltan datos de este producto",
    action: "Volvé al carrito y completalos",
    severity: "inline",
  },
  INPUT_SCHEMA_INVALID: {
    title: "Formato de datos inválido",
    action: "Revisá los datos del producto",
    severity: "inline",
  },
  CAPTCHA_FAILED: {
    title: "No pudimos verificar que sos humano",
    action: "Reintentá el captcha",
    severity: "inline",
  },
  CURRENCY_METHOD_MISMATCH: {
    title: "Ese método no sirve para esta moneda",
    action: "Elegí otro método de pago",
    severity: "inline",
  },
  WALLET_NOT_FOR_GUEST: {
    title: "La billetera requiere cuenta",
    action: "Iniciá sesión o elegí otro método",
    severity: "inline",
  },
  IDEMPOTENCY_CONFLICT: {
    title: "Ese intento ya se usó con otro carrito",
    action: "Recargá el checkout y probá de nuevo",
    severity: "banner",
  },
  VARIANT_UNAVAILABLE: {
    title: "Un producto ya no está disponible",
    action: "Quitalo del carrito para continuar",
    severity: "banner",
  },
  INSUFFICIENT_STOCK: {
    title: "No hay stock suficiente",
    action: "Ajustá la cantidad en el carrito",
    severity: "banner",
  },
  GUEST_EMAIL_MISMATCH: {
    title: "El email no coincide con el del pedido",
    action: "Usá el correo con el que compraste",
    severity: "inline",
  },
  EMAIL_NOT_VERIFIED: {
    title: "Verificá tu email para vincular el pedido",
    action: "Revisá tu correo de verificación",
    severity: "page",
  },
  ORDER_NOT_FOUND: {
    title: "No encontramos ese pedido",
    action: "Revisá el enlace o recuperá tu pedido",
    severity: "page",
  },
  ORDER_NOT_PAYABLE: {
    title: "Este pedido ya no admite pago",
    action: "Revisá el estado del pedido",
    severity: "banner",
  },
  START_PAYMENT_FAILED: {
    title: "No pudimos iniciar el pago",
    action: "Reintentá en unos segundos",
    severity: "banner",
  },
  PAYMENT_METHOD_DISABLED: {
    title: "Ese método no está disponible ahora",
    action: "Elegí otro método de pago",
    severity: "inline",
  },
  AMOUNT_MISMATCH: {
    title: "El monto cambió",
    action: "Volvé al resumen y confirmá el total",
    severity: "banner",
  },
  WALLET_CURRENCY: {
    title: "La billetera opera solo en bolivianos",
    action: "Cambiá la moneda o elegí otro método",
    severity: "inline",
  },
  INSUFFICIENT_WALLET: {
    title: "Saldo insuficiente en tu billetera",
    action: "Elegí otro método de pago",
    severity: "inline",
  },
  FX_RATE_MISSING: {
    title: "No hay tipo de cambio disponible",
    action: "Avisanos y probá más tarde",
    severity: "page",
  },
  VARIANT_PRICE_INCOMPLETE: {
    title: "Este producto no tiene precio publicado",
    action: "Quitalo del carrito o probá más tarde",
    severity: "banner",
  },
  PRICE_CURRENCY_INVALID: {
    title: "Moneda no soportada",
    action: "Cambiá la moneda del selector",
    severity: "inline",
  },
  RATE_LIMITED: {
    title: "Demasiados intentos",
    action: "Esperá unos minutos y volvé a intentar",
    severity: "banner",
  },
  REFUND_ITEM_NOT_IN_ORDER: {
    title: "Ese ítem no pertenece al pedido",
    action: "Elegí un ítem del pedido",
    severity: "inline",
  },
  REFUND_ITEM_ALREADY_ACTIVE: {
    title: "Ese ítem ya tiene un reembolso en curso",
    action: "Esperá la resolución del reembolso",
    severity: "inline",
  },
  REFUND_EXCEEDS_ITEM_PAID: {
    title: "El monto supera lo pagado por ese ítem",
    action: "Ajustá el monto solicitado",
    severity: "inline",
  },
};

export const CHECKOUT_ERROR_FALLBACK: CheckoutErrorCopy = {
  title: "Algo salió mal",
  action: "Probá de nuevo en unos segundos",
  severity: "page",
};

/** Lista cerrada para el test de cobertura total (AC-SF-24 / AC-SF-33). */
export const CHECKOUT_ERROR_CODES = Object.keys(CHECKOUT_ERROR_COPY);

export function checkoutErrorCopy(code: string | null | undefined): CheckoutErrorCopy {
  return (code && CHECKOUT_ERROR_COPY[code]) || CHECKOUT_ERROR_FALLBACK;
}
