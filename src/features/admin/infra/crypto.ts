import "server-only";
import { createHmac, hkdfSync } from "node:crypto";
import {
  decodeKeyringBlob,
  encodeKeyringBlob,
} from "../../../../scripts/keyring-blob.mjs";
import { KEYRING_INVALID } from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import {
  getActiveKey,
  getActiveKeyVersion,
  getKeyByVersion,
  getKeyringVersions,
} from "../../../lib/crypto/data-keyring";

/**
 * Cifrado y hash de unidades de stock propio.
 *
 * Compone el keyring ÚNICO de Entrega (`src/lib/crypto/data-keyring.ts` +
 * `scripts/keyring-blob.mjs`): no hay segundo lector de `PLAYNEX_DATA_KEYRING`
 * ni una reimplementación de AES.
 *
 * Separación de propósito (AC-INV-6, R3): el hash usa una clave derivada por
 * HKDF con `info` propio, no la clave de cifrado.
 */

const HASH_INFO = "playnex:stock:content-hash:v1";
const HASH_KEY_LENGTH = 32;
/**
 * Versión FIJA del keyring para el IKM, nunca la activa: si rotara la activa,
 * todo `content_hash` cambiaría y `UNIQUE (variant_id, content_hash)` dejaría
 * de deduplicar. La versión 1 no se retira.
 */
const HASH_KEY_VERSION = 1;

function asKeyringInvalid(error: unknown): never {
  if (error instanceof BusinessError) throw error;
  throw new BusinessError(KEYRING_INVALID);
}

/** Cifra el payload canónico con la clave activa. Blob = versión | nonce | texto | tag. */
export function encryptUnitPayload(plaintext: string): Buffer {
  try {
    return encodeKeyringBlob(Buffer.from(plaintext, "utf8"), getActiveKey());
  } catch (error) {
    asKeyringInvalid(error);
  }
}

/**
 * Descifra probando la activa y luego el resto del keyring (rotación).
 * Solo para verificación/tests: el contenido no se expone en listados.
 */
export function decryptUnitPayload(blob: Buffer): string {
  if (!Buffer.isBuffer(blob) || blob.length === 0) {
    throw new BusinessError(KEYRING_INVALID);
  }
  const active = getActiveKeyVersion();
  const ordered = [active, ...getKeyringVersions().filter((v) => v !== active)];
  for (const version of ordered) {
    try {
      return decodeKeyringBlob(blob, getKeyByVersion(version)).toString("utf8");
    } catch {
      // Tag inválido con esta versión: probamos la siguiente.
    }
  }
  throw new BusinessError(KEYRING_INVALID);
}

/** `k_hash = HKDF-SHA256(ikm = getKeyByVersion(1), salt = "", info = ...)`. */
export function contentHashKey(): Buffer {
  const ikm = getKeyByVersion(HASH_KEY_VERSION);
  return Buffer.from(
    hkdfSync("sha256", ikm, Buffer.alloc(0), HASH_INFO, HASH_KEY_LENGTH),
  );
}

/** `content_hash = HMAC-SHA256(k_hash, utf8(canonical))`. */
export function contentHashFor(canonical: string): Buffer {
  return createHmac("sha256", contentHashKey())
    .update(canonical, "utf8")
    .digest();
}
