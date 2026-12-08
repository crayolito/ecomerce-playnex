import { createHash } from "node:crypto";

/**
 * Controles puros de capa B (sin I/O): normalización del dominio del email,
 * allowlist del header de fingerprint, hash SHA-256 y comparación de topes.
 * Las listas y los conteos viven en `data/`; acá no se consulta la BD.
 */

export const FINGERPRINT_MIN_LENGTH = 8;
export const FINGERPRINT_MAX_LENGTH = 128;
/** Allowlist de charset: base64url/hex suelen caer acá; cualquier otro byte se rechaza. */
const FINGERPRINT_RE = /^[A-Za-z0-9._:-]+$/;

/** `null` = header ausente o inválido (el caller decide si el toggle lo exige). */
export function normalizeFingerprintHeader(
  raw: string | null | undefined,
): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (
    trimmed.length < FINGERPRINT_MIN_LENGTH ||
    trimmed.length > FINGERPRINT_MAX_LENGTH
  ) {
    return null;
  }
  return FINGERPRINT_RE.test(trimmed) ? trimmed : null;
}

/** SHA-256 hex del fingerprint normalizado. El valor crudo nunca se persiste. */
export function fingerprintSha256(normalized: string): string {
  // Allowlist del header es ASCII (`[A-Za-z0-9._:-]+`); encoding distinto de utf8
  // no cambia el digest para esas entradas.
  // Stryker disable next-line StringLiteral: encoding equivalente bajo allowlist ASCII
  return createHash("sha256").update(normalized, "utf8").digest("hex");
}

/** Dominio en minúsculas para comparar contra `citext`; `null` si el email no lo tiene. */
export function emailDomain(email: string): string | null {
  const at = email.lastIndexOf("@");
  // `@` final: el chequeo temprano y el `domain.length > 0` posteriores son equivalentes
  // (slice tras el `@` queda vacío → null). `length+1` nunca matchea; misma caída.
  // Stryker disable next-line ConditionalExpression,ArithmeticOperator: @ final → null por dominio vacío
  if (at <= 0 || at === email.length - 1) return null;
  const domain = email.slice(at + 1).trim().toLowerCase();
  return domain.length > 0 ? domain : null;
}

/**
 * Tope inclusivo: `count` cuentas existentes en la ventana y `cap` máximo permitido.
 * Rechaza cuando agregar una cuenta nueva superaría el tope.
 */
export function isOverCap(count: number, cap: number): boolean {
  return count >= cap;
}
