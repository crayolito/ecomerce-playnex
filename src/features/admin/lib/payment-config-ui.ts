import type { ActionErrorShape } from "../../../lib/errors/action-error";
import {
  INTERNAL_ERROR,
  PAYMENT_ALERT_NOT_CONFIGURED,
  PAYMENT_CONFIG_CONFLICT,
  PAYMENT_CONFIG_UNAVAILABLE,
  PAYMENT_CREDENTIAL_INVALID,
  PAYMENT_QR_INVALID,
  PASSWORD_NOT_SET,
  RATE_LIMITED,
  REAUTH_EXPIRED,
  REAUTH_FAILED,
  REAUTH_LOCKED,
  REAUTH_REQUIRED,
  defaultTitleForCode,
} from "../../../lib/errors/codes";

export type PaymentReauthScope =
  | "payment_credential:write"
  | "payment_qr:upload"
  | "payment_qr:publish"
  | "payment_qr:rollback";

export type PaymentQrHistoryItem = {
  id: string;
  version: number;
  status: "draft" | "published" | "archived";
  createdAt: string;
  publishedAt: string | null;
  archivedAt: string | null;
  createdByLabel: string | null;
  publishedByLabel: string | null;
  sha256Hex: string;
  format: string;
  width: number;
  height: number;
  bytes: number;
};

export type PaymentQrHistoryPage = {
  items: PaymentQrHistoryItem[];
  nextCursor: number | null;
};

export type PaymentConfigErrorCopy = {
  code: string;
  title: string;
  detail: string | null;
  correlationId: string | null;
  retryAfterSec: number | null;
  passwordNotSet: boolean;
};

const SERVER_ERROR_CODES: ReadonlySet<string> = new Set([
  PAYMENT_CONFIG_UNAVAILABLE,
  INTERNAL_ERROR,
  PAYMENT_ALERT_NOT_CONFIGURED,
]);

const DETAIL_BY_CODE: Readonly<Record<string, string>> = {
  [PAYMENT_CREDENTIAL_INVALID]:
    "El valor no cumple el formato esperado para este campo (por ejemplo, URL https sin query).",
  [PAYMENT_CONFIG_CONFLICT]:
    "Otra persona guardó cambios. Recargá la pantalla y volvé a intentar.",
  [PAYMENT_ALERT_NOT_CONFIGURED]:
    "Falta configurar el correo de soporte para registrar el cambio de forma segura.",
  [PAYMENT_QR_INVALID]:
    "La imagen no pasó la verificación de tamaño, formato (JPG/PNG) o huella sha256.",
  [PASSWORD_NOT_SET]:
    "Tu cuenta usa Google y no tiene contraseña. Configurá una contraseña desde el flujo de recuperación para poder confirmar cambios.",
};

/** Errores de proof que obligan a pedir una re-autenticación nueva. */
export function isReauthRefreshCode(code: string): boolean {
  return code === REAUTH_EXPIRED || code === REAUTH_REQUIRED;
}

/** Copy seguro: nunca stack, SQL ni internals; `correlationId` solo en 5xx. */
export function paymentConfigErrorCopy(error: ActionErrorShape["error"]): PaymentConfigErrorCopy {
  const base = defaultTitleForCode(error.code);
  let detail = DETAIL_BY_CODE[error.code] ?? null;
  if (error.code === REAUTH_FAILED) detail = "Revisá la contraseña e intentá de nuevo.";
  if (error.code === RATE_LIMITED || error.code === REAUTH_LOCKED) {
    detail = error.retryAfterSec
      ? `Esperá ${error.retryAfterSec} s antes de volver a intentar.`
      : "Esperá antes de volver a intentar.";
  }
  return {
    code: error.code,
    title: base,
    detail,
    correlationId: SERVER_ERROR_CODES.has(error.code) ? error.correlationId : null,
    retryAfterSec: error.retryAfterSec ?? null,
    passwordNotSet: error.code === PASSWORD_NOT_SET,
  };
}

export function freshReauthCopyForScope(scope: PaymentReauthScope): string {
  switch (scope) {
    case "payment_credential:write":
      return "Confirmá tu contraseña para guardar una credencial de pago.";
    case "payment_qr:upload":
      return "Confirmá tu contraseña para subir o adjuntar una imagen de QR.";
    case "payment_qr:publish":
      return "Confirmá tu contraseña para publicar esta versión del QR.";
    case "payment_qr:rollback":
      return "Confirmá tu contraseña para restaurar una versión anterior del QR.";
  }
}

export function formatShortDateTime(iso: string | null): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("es-BO", {
    dateStyle: "short",
    timeStyle: "short",
  }).format(date);
}

/** Preview admin-only: la ruta valida sesión admin y redirige a Cloudinary con no-store/noindex. */
export function paymentQrPreviewUrl(methodCode: string, version: number): string {
  return `/api/admin/payment-config/qr/preview?methodCode=${encodeURIComponent(methodCode)}&version=${version}`;
}

export function bytesToHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
