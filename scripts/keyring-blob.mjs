/**
 * Contrato PLAYNEX_DATA_KEYRING (design § blob AES-256-GCM):
 * blob = 1 byte versión + 12 nonce + ciphertext + 16 tag
 *
 * Solo parse/encode. No genera ni persiste claves de despliegue.
 */
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

export const KEYRING_BLOB_INVALID = "KEYRING_BLOB_INVALID";

/** Versión de layout documentada en `.env.example` / design. */
export const KEYRING_BLOB_VERSION = 1;
export const KEYRING_NONCE_LENGTH = 12;
export const KEYRING_TAG_LENGTH = 16;
export const KEYRING_AES_KEY_LENGTH = 32;
/** Mínimo: versión + nonce + tag (ciphertext puede ser vacío). */
export const KEYRING_BLOB_MIN_LENGTH =
  1 + KEYRING_NONCE_LENGTH + KEYRING_TAG_LENGTH;

export class KeyringBlobError extends Error {
  /**
   * @param {string} message
   * @param {{ cause?: unknown }} [opts]
   */
  constructor(message, opts = {}) {
    super(message, opts.cause !== undefined ? { cause: opts.cause } : undefined);
    this.name = "KeyringBlobError";
    this.code = KEYRING_BLOB_INVALID;
  }
}

/**
 * @param {unknown} key
 * @returns {Buffer}
 */
function requireAesKey(key) {
  if (!Buffer.isBuffer(key) || key.length !== KEYRING_AES_KEY_LENGTH) {
    throw new KeyringBlobError(
      `AES-256 key must be ${KEYRING_AES_KEY_LENGTH} bytes`,
    );
  }
  return key;
}

/**
 * @param {Buffer | Uint8Array | string} plaintext
 * @param {Buffer} aesKey 32 bytes (ephemeral in tests; never commit deploy keys)
 * @param {{ nonce?: Buffer }} [opts]
 * @returns {Buffer} version | nonce | ciphertext | tag
 */
export function encodeKeyringBlob(plaintext, aesKey, opts = {}) {
  const key = requireAesKey(aesKey);
  const plain = Buffer.isBuffer(plaintext)
    ? plaintext
    : Buffer.from(plaintext);

  const nonce =
    opts.nonce !== undefined
      ? opts.nonce
      : randomBytes(KEYRING_NONCE_LENGTH);
  if (!Buffer.isBuffer(nonce) || nonce.length !== KEYRING_NONCE_LENGTH) {
    throw new KeyringBlobError(
      `nonce must be ${KEYRING_NONCE_LENGTH} bytes`,
    );
  }

  const cipher = createCipheriv("aes-256-gcm", key, nonce);
  const ciphertext = Buffer.concat([cipher.update(plain), cipher.final()]);
  const tag = cipher.getAuthTag();
  if (tag.length !== KEYRING_TAG_LENGTH) {
    throw new KeyringBlobError(
      `auth tag must be ${KEYRING_TAG_LENGTH} bytes`,
    );
  }

  return Buffer.concat([
    Buffer.from([KEYRING_BLOB_VERSION]),
    nonce,
    ciphertext,
    tag,
  ]);
}

/**
 * @param {Buffer | Uint8Array} blob
 * @param {Buffer} aesKey
 * @returns {Buffer} plaintext
 */
export function decodeKeyringBlob(blob, aesKey) {
  const key = requireAesKey(aesKey);
  const buf = Buffer.isBuffer(blob) ? blob : Buffer.from(blob);

  if (buf.length < KEYRING_BLOB_MIN_LENGTH) {
    throw new KeyringBlobError(
      `blob truncated: need ≥ ${KEYRING_BLOB_MIN_LENGTH} bytes`,
    );
  }

  const version = buf[0];
  if (version !== KEYRING_BLOB_VERSION) {
    throw new KeyringBlobError(
      `unsupported or missing blob version: ${version}`,
    );
  }

  const nonce = buf.subarray(1, 1 + KEYRING_NONCE_LENGTH);
  const tag = buf.subarray(buf.length - KEYRING_TAG_LENGTH);
  const ciphertext = buf.subarray(
    1 + KEYRING_NONCE_LENGTH,
    buf.length - KEYRING_TAG_LENGTH,
  );

  try {
    const decipher = createDecipheriv("aes-256-gcm", key, nonce);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  } catch (cause) {
    throw new KeyringBlobError("auth tag invalid or ciphertext corrupt", {
      cause,
    });
  }
}

/**
 * Parsea el valor de env (base64 del blob binario). Vacío → error tipado.
 * @param {string | null | undefined} envValue
 * @returns {Buffer}
 */
export function parseKeyringEnvValue(envValue) {
  if (envValue == null || String(envValue).trim() === "") {
    throw new KeyringBlobError("PLAYNEX_DATA_KEYRING is empty");
  }
  let raw;
  try {
    raw = Buffer.from(String(envValue).trim(), "base64");
  } catch (cause) {
    throw new KeyringBlobError("PLAYNEX_DATA_KEYRING is not valid base64", {
      cause,
    });
  }
  if (raw.length < KEYRING_BLOB_MIN_LENGTH) {
    throw new KeyringBlobError(
      `blob truncated: need ≥ ${KEYRING_BLOB_MIN_LENGTH} bytes`,
    );
  }
  if (raw[0] !== KEYRING_BLOB_VERSION) {
    throw new KeyringBlobError(
      `unsupported or missing blob version: ${raw[0]}`,
    );
  }
  return raw;
}

/**
 * Serializa blob binario a string env (base64).
 * @param {Buffer} blob
 * @returns {string}
 */
export function encodeKeyringEnvValue(blob) {
  if (!Buffer.isBuffer(blob) || blob.length < KEYRING_BLOB_MIN_LENGTH) {
    throw new KeyringBlobError("cannot encode invalid keyring blob");
  }
  if (blob[0] !== KEYRING_BLOB_VERSION) {
    throw new KeyringBlobError(
      `unsupported or missing blob version: ${blob[0]}`,
    );
  }
  return blob.toString("base64");
}
