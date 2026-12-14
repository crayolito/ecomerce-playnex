import "server-only";
import {
  CONFIG_MISSING,
  KEYRING_INVALID,
} from "../errors/codes";
import { BusinessError } from "../errors/problem";
import {
  getActiveKey,
  getActiveKeyVersion,
  getKeyByVersion,
  getKeyringVersions,
} from "./data-keyring";
import { decodeKeyringBlob, encodeKeyringBlob } from "../../../scripts/keyring-blob.mjs";

/**
 * Cifrado de credenciales de pago (specs/pagos-config-admin, AC-PC-02/03).
 *
 * Reutiliza el formato blob de `scripts/keyring-blob.mjs` sin AAD (el helper no
 * lo soporta); el binding método/campo lo garantizan las columnas y la allowlist.
 * Único lector de la variable de keyring sigue siendo `data-keyring.ts`.
 */
export type PaymentSecretContext = {
  methodCode: string;
  fieldKey: string;
};

export type PaymentSecretErrorCode =
  | typeof CONFIG_MISSING
  | typeof KEYRING_INVALID;

export type SealPaymentSecretResult =
  | { ok: true; blob: Buffer }
  | { ok: false; code: PaymentSecretErrorCode };

export type OpenPaymentSecretResult =
  | { ok: true; value: string }
  | { ok: false; code: PaymentSecretErrorCode };

function asSecretError(error: unknown): PaymentSecretErrorCode {
  if (error instanceof BusinessError) {
    if (error.code === CONFIG_MISSING) return CONFIG_MISSING;
    return KEYRING_INVALID;
  }
  return KEYRING_INVALID;
}

function contextBinding(ctx: PaymentSecretContext): void {
  // El blob estándar no tiene AAD; el binding viaja en la fila (method_code,
  // field_key) y se valida contra la allowlist antes de descifrar. Se mantiene
  // el parámetro para no cambiar el contrato cuando se añada AAD en el futuro.
  void ctx;
}

/** Cifra un secreto con la clave activa; cada llamada usa un nonce nuevo. */
export function sealPaymentSecret(
  plaintext: string,
  ctx: PaymentSecretContext,
): SealPaymentSecretResult {
  contextBinding(ctx);
  if (typeof plaintext !== "string" || plaintext.length === 0) {
    return { ok: false, code: KEYRING_INVALID };
  }
  try {
    const blob = encodeKeyringBlob(Buffer.from(plaintext, "utf8"), getActiveKey());
    return { ok: true, blob };
  } catch (error) {
    return { ok: false, code: asSecretError(error) };
  }
}

/** Descifra probando la clave activa y luego el resto del keyring (rotación). */
export function openPaymentSecret(
  blob: Buffer | Uint8Array,
  ctx: PaymentSecretContext,
): OpenPaymentSecretResult {
  contextBinding(ctx);
  if (!(blob instanceof Uint8Array) || blob.length === 0) {
    return { ok: false, code: KEYRING_INVALID };
  }

  let versions: number[];
  let active: number;
  try {
    versions = getKeyringVersions();
    active = getActiveKeyVersion();
  } catch (error) {
    return { ok: false, code: asSecretError(error) };
  }

  const ordered = [active, ...versions.filter((version) => version !== active)];
  for (const version of ordered) {
    try {
      const key = getKeyByVersion(version);
      const plaintext = decodeKeyringBlob(blob, key).toString("utf8");
      return { ok: true, value: plaintext };
    } catch (error) {
      if (error instanceof BusinessError) {
        // Keyring se volvió inválido/ausente entre versiones: fail-closed.
        return { ok: false, code: asSecretError(error) };
      }
      // Tag inválido con esta versión: probar la siguiente.
    }
  }
  return { ok: false, code: KEYRING_INVALID };
}

/**
 * Re-cifra un blob con la clave activa y nonce nuevo. No se usa todavía para
 * rotación masiva (deuda documentada); expone el contrato para un job futuro.
 */
export function reencryptPaymentSecret(
  blob: Buffer | Uint8Array,
  ctx: PaymentSecretContext,
): SealPaymentSecretResult {
  const opened = openPaymentSecret(blob, ctx);
  if (!opened.ok) return opened;
  return sealPaymentSecret(opened.value, ctx);
}
