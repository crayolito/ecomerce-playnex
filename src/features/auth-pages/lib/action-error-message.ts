import type { ActionErrorShape } from "../../../lib/errors/action-error";

/**
 * Traducción de códigos públicos (`AccesoError`) a copy de UI. El backend ya
 * decidió; la UI solo no expone internos ni detalles de seguridad.
 */
const MESSAGES: Record<string, string> = {
  INVALID_CREDENTIALS: "Email o contraseña incorrectos.",
  UNAUTHENTICATED: "Tu sesión expiró. Volvé a iniciar sesión.",
  RATE_LIMITED: "Demasiados intentos. Esperá unos minutos y probá de nuevo.",
  VALIDATION_FAILED: "Revisá los datos marcados e intentá de nuevo.",
  PASSWORD_POLICY_VIOLATION: "La contraseña no cumple los requisitos mínimos.",
  CURRENT_PASSWORD_INVALID: "La contraseña actual no es correcta.",
  TOKEN_INVALID: "El enlace es inválido o ya venció. Pedí uno nuevo.",
  CAPTCHA_FAILED: "No pudimos verificar el captcha. Intentá de nuevo.",
  CONFIG_MISSING: "El inicio de sesión no está disponible porque falta configurar el captcha.",
  ACCESS_NOT_ALLOWED: "No podemos procesar la solicitud desde esta conexión.",
  FORBIDDEN: "No tenés permiso para esta acción.",
  RESOURCE_NOT_FOUND: "No encontramos lo que buscabas.",
  OAUTH_FAILED: "No pudimos completar el ingreso con Google. Probá de nuevo.",
  GOOGLE_EMAIL_NOT_VERIFIED:
    "Tu correo de Google no está verificado. Verificalo y volvé a intentar.",
  GOOGLE_EMAIL_MISMATCH: "El correo de Google no coincide con el de tu cuenta.",
  LAST_AUTH_METHOD:
    "No podés desvincular Google: es tu único método de acceso.",
  PASSWORD_NOT_SET:
    "Tu cuenta usa Google. Creá una contraseña desde recuperar contraseña.",
};

export const AUTH_GENERIC_ERROR = "No pudimos completar la operación. Intentá de nuevo.";

export function authActionMessage(code: string): string {
  return MESSAGES[code] ?? AUTH_GENERIC_ERROR;
}

/** Error de campo del server, por nombre de campo (`email`, `password`, …). */
export function fieldServerError(
  error: ActionErrorShape | null,
  field: string,
): string | null {
  const values = error?.error.fields?.[field];
  return values && values.length > 0 ? "Revisá este campo." : null;
}
