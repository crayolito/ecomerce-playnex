import test from "node:test";
import assert from "node:assert/strict";
import {
  getCredentialField,
  getPaymentMethodSchema,
  PAYMENT_METHOD_SCHEMAS,
  validateCredentialField,
} from "../../src/features/payments/domain/payment-method-schema.ts";
import {
  getPaymentMethodEntry,
  isPaymentMethodAvailable,
  isQrStaticMethod,
  PAYMENT_METHOD_REGISTRY,
  PAYMENT_QR_STATIC_METHODS,
  resolveCheckoutMode,
} from "../../src/features/payments/domain/method-registry.ts";
import {
  ERROR_HTTP_STATUS,
  PAYMENT_ALERT_NOT_CONFIGURED,
  PAYMENT_CONFIG_CONFLICT,
  PAYMENT_CONFIG_UNAVAILABLE,
  PAYMENT_CREDENTIAL_INVALID,
  PAYMENT_QR_INVALID,
  PAYMENT_QR_NOT_FOUND,
  REAUTH_EXPIRED,
  REAUTH_FAILED,
  REAUTH_LOCKED,
  REAUTH_REQUIRED,
  defaultTitleForCode,
} from "../../src/lib/errors/codes.ts";

test("U1.1: binance_pay expone los 5 campos 1:1 con env", () => {
  const schema = getPaymentMethodSchema("binance_pay");
  assert.ok(schema);
  assert.deepEqual(
    schema.fields.map((f) => [f.fieldKey, f.envVar]),
    [
      ["api_key", "BINANCE_PAY_API_KEY"],
      ["api_secret", "BINANCE_PAY_API_SECRET"],
      ["merchant_id", "BINANCE_PAY_MERCHANT_ID"],
      ["webhook_public_key", "BINANCE_PAY_WEBHOOK_PUBLIC_KEY"],
      ["base_url", "BINANCE_PAY_BASE_URL"],
    ],
  );
  assert.deepEqual(schema.groups[0]!.fields.map((f) => f.fieldKey), [
    "api_key",
    "api_secret",
    "merchant_id",
    "webhook_public_key",
    "base_url",
  ]);
});

test("U1.1: máscara por campo: api_secret/webhook_public_key opaque; el resto prefix 4 first", () => {
  const schema = PAYMENT_METHOD_SCHEMAS.binance_pay;
  const byKey = Object.fromEntries(schema.fields.map((f) => [f.fieldKey, f]));
  assert.deepEqual(byKey.api_secret?.mask, { kind: "opaque" });
  assert.deepEqual(byKey.webhook_public_key?.mask, { kind: "opaque" });
  for (const key of ["api_key", "merchant_id", "base_url"]) {
    assert.deepEqual(byKey[key]?.mask, {
      kind: "prefix",
      visibleChars: 4,
      side: "first",
    });
  }
});

test("U1.1: qr_bob declara grupo bank_api vacío y sin field keys inventados", () => {
  const schema = getPaymentMethodSchema("qr_bob");
  assert.ok(schema);
  assert.equal(schema.groups.length, 1);
  assert.equal(schema.groups[0]!.id, "bank_api");
  assert.deepEqual(schema.groups[0]!.fields, []);
  assert.deepEqual(schema.fields, []);
  assert.match(schema.pendingDocumentation ?? "", /pendiente de documentación del banco/i);
});

test("U1.1: método o campo desconocido y bank_* → PAYMENT_CREDENTIAL_INVALID", () => {
  for (const [method, field, value] of [
    ["metodo_nuevo", "api_key", "x"],
    ["binance_pay", "campo_raro", "x"],
    ["qr_bob", "bank_api_key", "x"],
    ["qr_bob", "bank_secret", "x"],
  ] as const) {
    const result = validateCredentialField(method, field, value);
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.equal(result.code, PAYMENT_CREDENTIAL_INVALID);
      assert.equal(ERROR_HTTP_STATUS[PAYMENT_CREDENTIAL_INVALID], 422);
    }
  }
  assert.equal(getCredentialField("qr_bob", "bank_api_key"), null);
  assert.equal(getPaymentMethodSchema("externo"), null);
});

test("U1.1: validateCredentialField valida vacío, tipo, controles, largo y URL", () => {
  assert.deepEqual(validateCredentialField("binance_pay", "api_key", "  abc  "), {
    ok: true,
    value: "abc",
  });
  assert.equal(validateCredentialField("binance_pay", "api_key", "   ").ok, false);
  assert.equal(validateCredentialField("binance_pay", "api_key", 123).ok, false);
  assert.equal(validateCredentialField("binance_pay", "api_key", "abc\u0000def").ok, false);
  assert.equal(validateCredentialField("binance_pay", "api_key", "x".repeat(4_097)).ok, false);
  assert.equal(validateCredentialField("binance_pay", "api_key", "x".repeat(4_096)).ok, true);

  assert.equal(validateCredentialField("binance_pay", "base_url", "http://example.com").ok, false);
  assert.equal(validateCredentialField("binance_pay", "base_url", "https://user:pw@example.com").ok, false);
  assert.equal(validateCredentialField("binance_pay", "base_url", "https://example.com/?a=1").ok, false);
  assert.equal(validateCredentialField("binance_pay", "base_url", "no-es-url").ok, false);
  assert.deepEqual(
    validateCredentialField("binance_pay", "base_url", "https://bpay.binanceapi.com"),
    { ok: true, value: "https://bpay.binanceapi.com" },
  );

  const pem = "-----BEGIN PUBLIC KEY-----\nAAAA\n-----END PUBLIC KEY-----";
  assert.deepEqual(
    validateCredentialField("binance_pay", "webhook_public_key", pem),
    { ok: true, value: pem },
  );
});

test("U1.2: registro de modos: binance default fixed_qr, api apagado en v1, qrStatic allowlist", () => {
  const binance = getPaymentMethodEntry("binance_pay");
  assert.ok(binance);
  assert.equal(binance.defaultMode, "fixed_qr");
  assert.equal(binance.allowApiMode, false);
  assert.equal(binance.qrStatic, true);
  assert.deepEqual(binance.allowedModes, ["fixed_qr", "api"]);
  assert.equal(PAYMENT_METHOD_REGISTRY.binance_pay.currency, "USDT");

  const qrBob = getPaymentMethodEntry("qr_bob");
  assert.ok(qrBob);
  assert.equal(qrBob.defaultMode, "manual_qr");
  assert.equal(qrBob.qrStatic, false);

  assert.deepEqual(PAYMENT_QR_STATIC_METHODS, ["binance_pay"]);
  assert.equal(isQrStaticMethod("binance_pay"), true);
  assert.equal(isQrStaticMethod("qr_bob"), false);
  assert.equal(isQrStaticMethod("otro"), false);
  assert.equal(getPaymentMethodEntry("otro"), null);

  assert.equal(resolveCheckoutMode("binance_pay", {}), "fixed_qr");
  assert.equal(resolveCheckoutMode("binance_pay", { BINANCE_PAY_API_MODE: "false" }), "fixed_qr");
  assert.equal(resolveCheckoutMode("binance_pay", { BINANCE_PAY_API_MODE: "api" }), "fixed_qr");
  assert.equal(resolveCheckoutMode("qr_bob", {}), "manual_qr");
  assert.equal(resolveCheckoutMode("otro", {}), null);
});

test("U1.2: disponibilidad E1 por modo (fixed_qr no exige credenciales; api sí)", () => {
  const base = {
    methodCode: "binance_pay",
    qrPublishedVerified: false,
    cloudinaryConfigured: false,
    completeCredentials: false,
  };
  // fixed_qr: QR published verificado + Cloudinary, sin credenciales.
  assert.equal(
    isPaymentMethodAvailable({ ...base, mode: "fixed_qr", qrPublishedVerified: true, cloudinaryConfigured: true }),
    true,
  );
  assert.equal(
    isPaymentMethodAvailable({ ...base, mode: "fixed_qr", qrPublishedVerified: false, cloudinaryConfigured: true }),
    false,
  );
  assert.equal(
    isPaymentMethodAvailable({ ...base, mode: "fixed_qr", qrPublishedVerified: true, cloudinaryConfigured: false }),
    false,
  );
  // api: solo con juego completo de credenciales.
  assert.equal(
    isPaymentMethodAvailable({ ...base, mode: "api", completeCredentials: true }),
    true,
  );
  assert.equal(
    isPaymentMethodAvailable({
      ...base,
      mode: "api",
      completeCredentials: false,
      qrPublishedVerified: true,
      cloudinaryConfigured: true,
    }),
    false,
  );
  // sin QR ni credenciales → deshabilitado.
  assert.equal(isPaymentMethodAvailable(base), false);
  // qr_bob manual v1 sigue disponible como hoy.
  assert.equal(isPaymentMethodAvailable({ ...base, methodCode: "qr_bob" }), true);
  // método desconocido.
  assert.equal(isPaymentMethodAvailable({ ...base, methodCode: "otro" }), false);
});

test("U1.5: códigos nuevos registrados con status y título", () => {
  const expected: Array<[string, number]> = [
    [PAYMENT_CREDENTIAL_INVALID, 422],
    [PAYMENT_CONFIG_UNAVAILABLE, 503],
    [PAYMENT_CONFIG_CONFLICT, 409],
    [PAYMENT_QR_INVALID, 422],
    [PAYMENT_QR_NOT_FOUND, 404],
    [PAYMENT_ALERT_NOT_CONFIGURED, 503],
    [REAUTH_REQUIRED, 403],
    [REAUTH_EXPIRED, 403],
    [REAUTH_FAILED, 403],
    [REAUTH_LOCKED, 429],
  ];
  for (const [code, status] of expected) {
    assert.equal(ERROR_HTTP_STATUS[code], status, code);
    assert.notEqual(defaultTitleForCode(code), "Error", code);
  }
  assert.equal(ERROR_HTTP_STATUS.IMAGE_UPLOAD_NOT_CONFIGURED, 503);
  assert.equal(ERROR_HTTP_STATUS.PASSWORD_NOT_SET, 422);
});
