/**
 * U2 — cifrado y hash de unidades (AC-INV-5/6, R3/R3b).
 *
 * Round-trip, separación de claves (`k_hash ≠ k_enc`), determinismo del hash y
 * rotación: con la activa en v1 y luego en v2 el hash del mismo canónico no
 * cambia (si derivara de la activa, el dedupe se rompería al rotar).
 */
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import {
  contentHashFor,
  contentHashKey,
  decryptUnitPayload,
  encryptUnitPayload,
} from "../../src/features/admin/infra/crypto.ts";
import { canonicalizeUnit } from "../../src/features/admin/domain/stock-canonical.ts";

const key1 = randomBytes(32);
const key2 = randomBytes(32);

/** Mismo layout que `src/lib/crypto/data-keyring.ts`: [activa][v1][k1][v2][k2]… */
function keyring(activeVersion: number, entries: Array<[number, Buffer]>): string {
  return Buffer.concat([
    Buffer.from([activeVersion]),
    ...entries.flatMap(([version, key]) => [Buffer.from([version]), key]),
  ]).toString("base64");
}

const useKeyring = (activeVersion: number, entries: Array<[number, Buffer]>) => {
  process.env.PLAYNEX_DATA_KEYRING = keyring(activeVersion, entries);
};

const canonical = canonicalizeUnit({
  v: 1,
  fields: [
    { label: "Usuario", value: "ana" },
    { label: "Clave", value: "s3creta" },
  ],
});

test("round-trip: cifrar ⇒ descifrar devuelve el mismo texto", () => {
  useKeyring(1, [[1, key1]]);
  const blob = encryptUnitPayload(canonical);
  assert.ok(Buffer.isBuffer(blob));
  assert.equal(decryptUnitPayload(blob), canonical);
});

test("el blob es no determinista pero descifra igual (IV por operación)", () => {
  useKeyring(1, [[1, key1]]);
  const first = encryptUnitPayload(canonical);
  const second = encryptUnitPayload(canonical);
  assert.notDeepEqual(first, second);
  assert.equal(decryptUnitPayload(first), canonical);
  assert.equal(decryptUnitPayload(second), canonical);
});

test("k_hash ≠ k_enc: la clave del HMAC no es la del keyring", () => {
  useKeyring(1, [[1, key1]]);
  const hashKey = contentHashKey();
  assert.equal(hashKey.length, 32);
  assert.notDeepEqual(hashKey, key1);
});

test("hash: mismo canónico ⇒ mismos bytes; contenido distinto ⇒ hash distinto", () => {
  useKeyring(1, [[1, key1]]);
  const first = contentHashFor(canonical);
  const second = contentHashFor(canonical);
  assert.deepEqual(first, second);
  assert.equal(first.length, 32);

  const otherCanonical = canonicalizeUnit({
    v: 1,
    fields: [
      { label: "Usuario", value: "ana" },
      { label: "Clave", value: "otra" },
    ],
  });
  assert.notDeepEqual(contentHashFor(otherCanonical), first);
});

test("rotación v1→v2: el hash del mismo canónico no cambia (R3b)", () => {
  useKeyring(1, [[1, key1]]);
  const beforeRotation = contentHashFor(canonical);

  // Rota la activa a v2 conservando v1 (invariante operativa: la 1 no se retira).
  useKeyring(2, [
    [1, key1],
    [2, key2],
  ]);
  const afterRotation = contentHashFor(canonical);
  assert.deepEqual(afterRotation, beforeRotation);

  // El cifrado sí usa la nueva activa y sigue descifrándose.
  const blob = encryptUnitPayload(canonical);
  assert.equal(decryptUnitPayload(blob), canonical);
});

test("clave ausente ⇒ CONFIG_MISSING; sin versión 1 ⇒ KEYRING_INVALID", () => {
  delete process.env.PLAYNEX_DATA_KEYRING;
  assert.throws(
    () => contentHashFor(canonical),
    (error: unknown) =>
      typeof error === "object" &&
      error !== null &&
      (error as { code?: string }).code === "CONFIG_MISSING",
  );

  // Keyring solo con v2 (activa): el IKM fijo v1 no existe.
  useKeyring(2, [[2, key2]]);
  assert.throws(
    () => contentHashFor(canonical),
    (error: unknown) =>
      typeof error === "object" &&
      error !== null &&
      (error as { code?: string }).code === "KEYRING_INVALID",
  );
});
