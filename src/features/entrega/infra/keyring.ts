import "server-only";
import {
  KEYRING_BLOB_INVALID,
  decodeKeyringBlob,
  encodeKeyringBlob,
  KeyringBlobError,
} from "../../../../scripts/keyring-blob.mjs";
import { getActiveKey, getActiveKeyVersion, getKeyByVersion, getKeyringVersions } from "../../../lib/crypto/data-keyring";

/**
 * Wrapper de cifrado/descifrado de contenido entregado.
 * Usa EXACTAMENTE el formato de `scripts/keyring-blob.mjs` (AES-256-GCM) y
 * obtiene todas las claves del cargador único `lib/crypto/data-keyring`.
 * No lee `process.env` ni reimplementa AES.
 */

export class ContentDecodeError extends Error {
  readonly code = KEYRING_BLOB_INVALID;

  constructor() {
    super("delivered content is not decryptable");
    this.name = "ContentDecodeError";
  }
}

/** Cifra contenido con la clave activa. Blob = versión | nonce | ciphertext | tag. */
export function sealContent(content: unknown, key: Buffer = getActiveKey()): Buffer {
  const plaintext = Buffer.from(JSON.stringify(content), "utf8");
  return encodeKeyringBlob(plaintext, key);
}

/**
 * Descifra probando la clave activa primero y luego el resto del keyring.
 * Un tag inválido con TODAS las claves es fallo de DATOS (no de configuración):
 * el caller decide marcarlo `OWN_STOCK_PAYLOAD_INVALID` / vista sin contenido.
 */
export function openContent(
  blob: Buffer | Uint8Array,
): { value: unknown; keyVersion: number } {
  if (!Buffer.isBuffer(blob) || blob.length === 0) throw new ContentDecodeError();

  const versions = getKeyringVersions();
  const active = getActiveKeyVersion();
  const ordered = [active, ...versions.filter((version) => version !== active)];

  for (const version of ordered) {
    let plaintext: Buffer;
    try {
      plaintext = decodeKeyringBlob(blob, getKeyByVersion(version));
    } catch (error) {
      if (error instanceof KeyringBlobError) continue;
      throw error;
    }
    try {
      return { value: JSON.parse(plaintext.toString("utf8")) as unknown, keyVersion: version };
    } catch {
      throw new ContentDecodeError();
    }
  }
  throw new ContentDecodeError();
}
