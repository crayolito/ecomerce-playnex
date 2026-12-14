import { createHash } from "node:crypto";

/**
 * Política de enmascarado de credenciales (specs/pagos-config-admin, AC-PC-05/E2).
 * Único lugar donde se define cómo se muestra un secreto; lo usan el DTO admin,
 * `audit_log` y el payload del correo de aviso.
 */
export type MaskPolicy =
  | { kind: "prefix"; visibleChars: number; side: "first" | "last" }
  | { kind: "opaque" };

export const DEFAULT_MASK_POLICY: MaskPolicy = {
  kind: "prefix",
  visibleChars: 4,
  side: "first",
};

const BULLET = "•";
const OPAQUE_PREFIX = "configurada · huella ";

/** Huella corta (8 hex de sha256) usada por la política opaque. */
export function credentialFingerprint(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex").slice(0, 8);
}

function bullets(length: number): string {
  return BULLET.repeat(Math.max(0, length));
}

function normalizeVisibleChars(raw: number): number {
  if (!Number.isFinite(raw)) return 0;
  return Math.max(0, Math.floor(raw));
}

/**
 * Devuelve una pista enmascarada que nunca contiene el valor completo ni supera
 * su longitud original.
 */
export function maskCredential(
  value: string,
  policy: MaskPolicy = DEFAULT_MASK_POLICY,
): string {
  if (value.length === 0) return "";

  if (policy.kind === "opaque") {
    const output = `${OPAQUE_PREFIX}${credentialFingerprint(value)}`;
    // Umbral estricto: si la salida sería más larga que el secreto, solo bullets.
    if (value.length < output.length) return bullets(value.length);
    return output;
  }

  const visible = Math.min(normalizeVisibleChars(policy.visibleChars), value.length);
  if (visible <= 0 || value.length <= visible) {
    return bullets(value.length);
  }
  const hidden = bullets(value.length - visible);
  return policy.side === "last"
    ? `${hidden}${value.slice(-visible)}`
    : `${value.slice(0, visible)}${hidden}`;
}
