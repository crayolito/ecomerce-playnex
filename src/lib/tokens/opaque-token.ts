import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

const TOKEN_BYTES = 32;
const HASH_BYTES = 32;

export function generateOpaqueToken(): { plaintext: string; hash: Buffer } {
  const buf = randomBytes(TOKEN_BYTES);
  const plaintext = buf.toString("base64url");
  return { plaintext, hash: hashOpaqueToken(plaintext) };
}

export function hashOpaqueToken(plaintext: string): Buffer {
  return createHash("sha256").update(plaintext, "utf8").digest();
}

export function verifyOpaqueToken(plaintext: string, storedHash: Buffer): boolean {
  if (!Buffer.isBuffer(storedHash) || storedHash.length !== HASH_BYTES) return false;
  const computed = hashOpaqueToken(plaintext);
  if (computed.length !== storedHash.length) return false;
  return timingSafeEqual(computed, storedHash);
}

export const OPAQUE_TOKEN_BYTE_LENGTH = TOKEN_BYTES;
export const OPAQUE_TOKEN_HASH_BYTE_LENGTH = HASH_BYTES;
