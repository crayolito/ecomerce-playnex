import {
  INTERNAL_ERROR,
  RATE_LIMITED,
  WALLET_TOPUP_NOT_FOUND,
} from "../../../lib/errors/codes";

/**
 * Presentación pura de la recarga (S3/S4): montos rápidos, estados y copy de
 * errores/feedback. El servidor manda `code`; el texto en español vive acá.
 */

export const TOPUP_QUICK_AMOUNTS = ["20.00", "50.00", "100.00", "200.00", "500.00"] as const;

export type WalletTopupFormState =
  | { status: "idle" }
  | { status: "error"; code: string; correlationId: string };

export const INITIAL_WALLET_TOPUP_STATE: WalletTopupFormState = { status: "idle" };

export type WalletTopupStateKind =
  | "pending"
  | "success"
  | "review"
  | "mismatch"
  | "expired"
  | "rejected";

export function walletTopupStateKind(status: string): WalletTopupStateKind {
  switch (status) {
    case "confirmed":
    case "late_confirmed":
      return "success";
    case "review":
      return "review";
    case "mismatch":
      return "mismatch";
    case "expired":
      return "expired";
    case "rejected":
      return "rejected";
    default:
      return "pending";
  }
}

const TOPUP_ERROR_COPY: Record<string, string> = {
  WALLET_TOPUP_INVALID_AMOUNT:
    "El monto debe estar entre Bs 20 y Bs 500, con hasta 2 decimales.",
  WALLET_TOPUP_DAILY_LIMIT:
    "Superaste el límite diario de recargas (Bs 1.000). Probá con un monto menor o mañana.",
  WALLET_TOPUP_REVIEW_PENDING:
    "Tenés una recarga en revisión. Esperá a que se resuelva antes de crear otra.",
  WALLET_TOPUP_NOT_FOUND:
    "No encontramos esa recarga. Volvé a tu billetera e intentá de nuevo.",
  FX_RATE_MISSING: "No hay tipo de cambio disponible en este momento. Probá más tarde.",
  PAYMENT_METHOD_DISABLED:
    "La recarga con Binance no está disponible en este momento.",
  ACCESS_NOT_ALLOWED: "No podemos procesar la recarga desde esta conexión. Probá más tarde.",
  START_PAYMENT_FAILED:
    "No pudimos generar el monto de tu recarga. Probá de nuevo en unos segundos.",
  RATE_LIMITED: "Hiciste demasiados intentos. Esperá un momento y volvé a probar.",
  UNAUTHENTICATED: "Tu sesión venció. Iniciá sesión de nuevo.",
  VALIDATION_FAILED: "Revisá los datos e intentá de nuevo.",
  FORBIDDEN: "No podés realizar esta operación.",
};

const GENERIC_TOPUP_ERROR_COPY =
  "No pudimos completar la recarga. Probá de nuevo en unos minutos.";

export function walletTopupErrorCopy(code: string | null | undefined): string {
  if (!code) return GENERIC_TOPUP_ERROR_COPY;
  return TOPUP_ERROR_COPY[code] ?? GENERIC_TOPUP_ERROR_COPY;
}

export function walletTopupActionErrorMessage(
  code: string,
  correlationId: string | null | undefined,
): string {
  const message = walletTopupErrorCopy(code);
  if (code === INTERNAL_ERROR && correlationId) {
    return `${message} Código de referencia: ${correlationId}`;
  }
  return message;
}

export function walletTopupSyncFeedback(input: {
  result?: string | null;
  errorCode?: string | null;
  correlationId?: string | null;
}): string | null {
  if (input.errorCode) {
    if (input.errorCode === RATE_LIMITED) {
      return "Esperá unos segundos antes de verificar de nuevo.";
    }
    if (input.errorCode === WALLET_TOPUP_NOT_FOUND) {
      return "No encontramos esta recarga.";
    }
    if (input.errorCode === INTERNAL_ERROR && input.correlationId) {
      return `${walletTopupErrorCopy(input.errorCode)} Código de referencia: ${input.correlationId}`;
    }
    return walletTopupErrorCopy(input.errorCode);
  }
  switch (input.result) {
    case "error":
      return "No pudimos verificar el pago. Reintentá en unos segundos.";
    case "throttled":
      return "Esperá unos segundos antes de verificar de nuevo.";
    case "unconfigured":
      return "La verificación automática no está disponible en este momento.";
    case "synced":
      return "Todavía no registramos tu pago. Seguimos comprobando automáticamente.";
    default:
      return null;
  }
}

const ENTRY_TYPE_LABEL: Record<string, string> = {
  refund_credit: "Reembolso",
  purchase_debit: "Compra",
  purchase_reversal: "Reversión",
  admin_adjustment: "Ajuste",
  topup_credit: "Recarga",
};

export function walletEntryTypeLabel(type: string): string {
  return ENTRY_TYPE_LABEL[type] ?? type;
}
