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
  ACCESS_NOT_ALLOWED: "No podemos procesar la solicitud desde esta conexión.",
  FORBIDDEN: "No tenés permiso para esta acción.",
  RESOURCE_NOT_FOUND: "No encontramos lo que buscabas.",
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
