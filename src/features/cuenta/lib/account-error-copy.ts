/**
 * Copy humano para errores de los formularios de Cuenta (§5.4 / D7).
 * Nunca se renderiza `detail`, `title` ni el `code` crudo al usuario final.
 */
const ACCOUNT_ERROR_COPY: Record<string, string> = {
  CURRENT_PASSWORD_INVALID: "La contraseña actual no es correcta.",
  PASSWORD_POLICY_VIOLATION:
    "La contraseña debe tener entre 8 y 128 caracteres.",
  TOKEN_INVALID: "El enlace es inválido o ya venció. Pide uno nuevo.",
  CAPTCHA_FAILED:
    "No pudimos verificar que no eres un robot. Intenta de nuevo.",
  RATE_LIMITED:
    "Hiciste demasiados intentos. Espera un momento y vuelve a probar.",
  UNAUTHENTICATED: "Tu sesión venció. Inicia sesión de nuevo.",
};

const GENERIC_COPY =
  "No pudimos completar la operación. Prueba de nuevo en unos minutos.";

export function accountErrorCopy(code: string | undefined): string {
  if (!code) return GENERIC_COPY;
  return ACCOUNT_ERROR_COPY[code] ?? GENERIC_COPY;
}
