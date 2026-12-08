/**
 * Tipos del contrato de blob (implementación en `keyring-blob.mjs`).
 * Solo declaración: no genera ni persiste claves.
 */
export declare const KEYRING_BLOB_INVALID: "KEYRING_BLOB_INVALID";
export declare const KEYRING_BLOB_VERSION: 1;
export declare const KEYRING_NONCE_LENGTH: 12;
export declare const KEYRING_TAG_LENGTH: 16;
export declare const KEYRING_AES_KEY_LENGTH: 32;
export declare const KEYRING_BLOB_MIN_LENGTH: number;

export declare class KeyringBlobError extends Error {
  readonly code: "KEYRING_BLOB_INVALID";
  constructor(message: string, opts?: { cause?: unknown });
}

export declare function encodeKeyringBlob(
  plaintext: Buffer | Uint8Array | string,
  aesKey: Buffer,
  opts?: { nonce?: Buffer },
): Buffer;

export declare function decodeKeyringBlob(
  blob: Buffer | Uint8Array,
  aesKey: Buffer,
): Buffer;

export declare function parseKeyringEnvValue(envValue: string | null | undefined): Buffer;

export declare function encodeKeyringEnvValue(blob: Buffer): string;
