import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  credentialFingerprint,
  DEFAULT_MASK_POLICY,
  maskCredential,
  type MaskPolicy,
} from "../../src/features/payments/domain/credential-mask.ts";

test("máscara default: primeros 4 visibles y resto bullets (E2/AC-PC-05)", () => {
  assert.deepEqual(DEFAULT_MASK_POLICY, {
    kind: "prefix",
    visibleChars: 4,
    side: "first",
  });
  const secret = "BNB-CENT-1234-5678";
  const masked = maskCredential(secret);
  assert.equal(masked.slice(0, 4), "BNB-");
  assert.equal(masked.length, secret.length);
  assert.ok(masked.slice(4).split("").every((c) => c === "•"));
  assert.ok(!masked.includes("BNB-CENT-"));
  assert.ok(!masked.includes(secret));
});

test("prefix configurable: visibleChars y side first/last", () => {
  const secret = "abcdefghij";
  assert.equal(maskCredential(secret, { kind: "prefix", visibleChars: 2, side: "first" }), "ab••••••••");
  assert.equal(maskCredential(secret, { kind: "prefix", visibleChars: 3, side: "last" }), "•••••••hij");
  assert.equal(maskCredential(secret, { kind: "prefix", visibleChars: 0, side: "first" }), "••••••••••");
  assert.equal(maskCredential(secret, { kind: "prefix", visibleChars: -2, side: "first" }), "••••••••••");
});

test("valor corto o igual a visibleChars: solo bullets, nunca valor completo", () => {
  assert.equal(maskCredential(""), "");
  assert.equal(maskCredential("a"), "•");
  assert.equal(maskCredential("abcd"), "••••");
  assert.equal(maskCredential("abcdef", { kind: "prefix", visibleChars: 4, side: "first" }), "abcd••");
});

test("opaque: configurada + huella de 8 hex, sin caracteres del valor", () => {
  const secret = "BNB-CENT-secreto-largo-para-opaque-123";
  const masked = maskCredential(secret, { kind: "opaque" });
  const expectedHash = createHash("sha256").update(secret, "utf8").digest("hex").slice(0, 8);
  assert.equal(masked, `configurada · huella ${expectedHash}`);
  assert.equal(credentialFingerprint(secret), expectedHash);
  assert.ok(!masked.includes("BNB"));
  assert.ok(!masked.includes("secreto"));
});

test("opaque: valor corto cae a bullets y PEM largo usa huella", () => {
  assert.equal(maskCredential("corto", { kind: "opaque" }), "•••••");
  assert.equal(maskCredential("x".repeat(28), { kind: "opaque" }), "•".repeat(28));
  const pem =
    "-----BEGIN PUBLIC KEY-----\nMIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8A\n-----END PUBLIC KEY-----";
  const masked = maskCredential(pem, { kind: "opaque" });
  assert.match(masked, /^configurada · huella [0-9a-f]{8}$/);
  assert.ok(!masked.includes("BEGIN"));
  assert.ok(masked.length <= pem.length);
});

test("property: maskedHint nunca contiene el secreto completo ni supera su longitud", () => {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  let state = 0x12345678;
  const next = () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state;
  };
  const policies: MaskPolicy[] = [
    DEFAULT_MASK_POLICY,
    { kind: "prefix", visibleChars: 2, side: "last" },
    { kind: "prefix", visibleChars: 6, side: "first" },
    { kind: "opaque" },
  ];
  for (let len = 1; len <= 140; len += 1) {
    let value = "";
    for (let i = 0; i < len; i += 1) value += alphabet[next() % alphabet.length];
    for (const policy of policies) {
      const masked = maskCredential(value, policy);
      assert.ok(masked.length <= value.length, `len ${len} policy ${policy.kind}`);
      if (masked !== value) {
        assert.ok(!masked.includes(value), `secreto completo expuesto len ${len}`);
      }
      if (policy.kind === "opaque") {
        for (let start = 0; start + 4 <= value.length; start += 4) {
          assert.ok(
            !masked.includes(value.slice(start, start + 4)),
            `opaque expone substring de 4 chars (len ${len})`,
          );
        }
      }
    }
  }
});
