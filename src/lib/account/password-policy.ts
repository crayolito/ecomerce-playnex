import "server-only";

/**
 * Política de contraseña (D8, NIST): longitud mínima y máxima, sin reglas de
 * composición. Se aplica en registro, recuperación y cambio de contraseña.
 */
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;

export type PasswordPolicyResult =
  | { ok: true }
  | { ok: false; codes: string[] };

export function validatePassword(plain: string): PasswordPolicyResult {
  const codes: string[] = [];
  if (plain.length < PASSWORD_MIN_LENGTH) codes.push("too_short");
  if (plain.length > PASSWORD_MAX_LENGTH) codes.push("too_long");
  return codes.length === 0 ? { ok: true } : { ok: false, codes };
}
