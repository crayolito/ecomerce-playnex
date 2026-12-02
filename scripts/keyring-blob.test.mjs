/**
 * AC-T4 — keyring blob nivel 3 (happy + errores tipados + contrato shape).
 * node --test scripts/keyring-blob.test.mjs
 */
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  KEYRING_AES_KEY_LENGTH,
  KEYRING_BLOB_INVALID,
  KEYRING_BLOB_MIN_LENGTH,
  KEYRING_BLOB_VERSION,
  KEYRING_NONCE_LENGTH,
  KEYRING_TAG_LENGTH,
  KeyringBlobError,
  decodeKeyringBlob,
  encodeKeyringBlob,
  encodeKeyringEnvValue,
  parseKeyringEnvValue,
} from "./keyring-blob.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** Clave efímera de test — no es material de despliegue. */
function testKey() {
  return randomBytes(KEYRING_AES_KEY_LENGTH);
}

test("AC-T4 happy: round-trip encode/decode", () => {
  const key = testKey();
  const plain = Buffer.from("playnex-keyring-payload-v1", "utf8");
  const blob = encodeKeyringBlob(plain, key);
  assert.equal(blob[0], KEYRING_BLOB_VERSION);
  assert.equal(
    blob.length,
    1 + KEYRING_NONCE_LENGTH + plain.length + KEYRING_TAG_LENGTH,
  );
  const out = decodeKeyringBlob(blob, key);
  assert.deepEqual(out, plain);
});

test("AC-T4 happy: env base64 round-trip (shape contrato)", () => {
  const key = testKey();
  const plain = Buffer.from([0x01, 0x02, 0xfe]);
  const blob = encodeKeyringBlob(plain, key);
  const env = encodeKeyringEnvValue(blob);
  const parsed = parseKeyringEnvValue(env);
  assert.deepEqual(parsed, blob);
  assert.deepEqual(decodeKeyringBlob(parsed, key), plain);
});

test("AC-T4 error: blob truncado → KEYRING_BLOB_INVALID", () => {
  const key = testKey();
  const short = Buffer.alloc(KEYRING_BLOB_MIN_LENGTH - 1, 0);
  short[0] = KEYRING_BLOB_VERSION;
  assert.throws(
    () => decodeKeyringBlob(short, key),
    (err) =>
      err instanceof KeyringBlobError && err.code === KEYRING_BLOB_INVALID,
  );
});

test("AC-T4 error: sin versión válida → KEYRING_BLOB_INVALID", () => {
  const key = testKey();
  const plain = Buffer.from("x");
  const good = encodeKeyringBlob(plain, key);
  const badVersion = Buffer.from(good);
  badVersion[0] = 0; // versión no soportada / “sin versión” de contrato
  assert.throws(
    () => decodeKeyringBlob(badVersion, key),
    (err) =>
      err instanceof KeyringBlobError && err.code === KEYRING_BLOB_INVALID,
  );
});

test("AC-T4 error: tag inválido → KEYRING_BLOB_INVALID (no traga plaintext)", () => {
  const key = testKey();
  const plain = Buffer.from("secret-bytes");
  const blob = encodeKeyringBlob(plain, key);
  const tampered = Buffer.from(blob);
  const last = tampered.length - 1;
  tampered[last] = tampered[last] ^ 0xff;
  assert.throws(
    () => decodeKeyringBlob(tampered, key),
    (err) =>
      err instanceof KeyringBlobError && err.code === KEYRING_BLOB_INVALID,
  );
});

test("AC-T4 error: env vacío → KEYRING_BLOB_INVALID", () => {
  assert.throws(
    () => parseKeyringEnvValue(""),
    (err) =>
      err instanceof KeyringBlobError && err.code === KEYRING_BLOB_INVALID,
  );
  assert.throws(
    () => parseKeyringEnvValue("   "),
    (err) =>
      err instanceof KeyringBlobError && err.code === KEYRING_BLOB_INVALID,
  );
});

test("segundo eje contrato: .env.example documenta shape blob = helper", () => {
  const example = readFileSync(join(root, ".env.example"), "utf8");
  assert.match(example, /PLAYNEX_DATA_KEYRING=/);
  assert.doesNotMatch(
    example,
    /PLAYNEX_DATA_KEYRING=.+/,
    "plantilla no debe pegar valor real en la misma línea",
  );
  assert.match(example, /AES-256-GCM/i);
  assert.match(example, /1\s*byte\s*versi[oó]n/i);
  assert.match(example, /12\s*(bytes?\s*)?nonce/i);
  assert.match(example, /16\s*(bytes?\s*)?tag/i);
  assert.match(example, /ciphertext/i);
  // Constantes del helper = contrato design (no drift silencioso)
  assert.equal(KEYRING_BLOB_VERSION, 1);
  assert.equal(KEYRING_NONCE_LENGTH, 12);
  assert.equal(KEYRING_TAG_LENGTH, 16);
  assert.equal(KEYRING_BLOB_MIN_LENGTH, 1 + 12 + 16);
});

test("segundo eje contrato: DSN roles documentados en .env.example", () => {
  const example = readFileSync(join(root, ".env.example"), "utf8");
  assert.match(example, /playnex_app_/);
  assert.match(example, /playnex_migrator_/);
  assert.match(example, /playnex_test/);
  assert.match(example, /127\.0\.0\.1:15437/);
});
