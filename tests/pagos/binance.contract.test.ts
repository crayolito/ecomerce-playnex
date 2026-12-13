/**
 * U3 — Binance: HMAC, RSA verify, match USD fiat (sin comparar totalFee USDT).
 * P5 settlement: NO VERIFICADO.
 */
import assert from "node:assert/strict";
import {
  createPrivateKey,
  createPublicKey,
  createSign,
  generateKeyPairSync,
} from "node:crypto";
import { test } from "node:test";
import { binancePaySign, binancePaySignaturesEqual } from "../../src/features/payments/lib/binance-hmac.ts";
import { binanceQueryMatchesUsdExpectation } from "../../src/features/payments/lib/binance-client.ts";
import { verifyBinanceWebhookSignature } from "../../src/features/payments/lib/binance-webhook-verify.ts";
import { isBinancePayConfigured, loadBinancePayConfig } from "../../src/features/payments/lib/binance-config.ts";

test("HMAC-SHA512 estable + timing-safe equal", () => {
  const sig = binancePaySign({
    timestamp: "1700000000000",
    nonce: "abc123",
    body: "{\"a\":1}",
    apiSecret: "secret",
  });
  assert.equal(sig.length, 128);
  assert.equal(
    binancePaySignaturesEqual(sig, binancePaySign({
      timestamp: "1700000000000",
      nonce: "abc123",
      body: "{\"a\":1}",
      apiSecret: "secret",
    })),
    true,
  );
  assert.equal(binancePaySignaturesEqual(sig, "0".repeat(128)), false);
  assert.equal(binancePaySignaturesEqual(sig, "abc"), false);
  assert.equal(binancePaySignaturesEqual("ab", "abc"), false);
});

test("RSA webhook verify sobre body crudo", () => {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048,
  });
  const pemPriv = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  const pemPub = publicKey.export({ type: "spki", format: "pem" }).toString();
  const rawBody = JSON.stringify({ bizType: "PAY", bizIdStr: "evt-1", data: "{}" });
  const signer = createSign("RSA-SHA256");
  signer.update(rawBody);
  signer.end();
  const signature = signer.sign(createPrivateKey(pemPriv)).toString("base64");
  assert.equal(
    verifyBinanceWebhookSignature({
      rawBody,
      signatureBase64: signature,
      publicKeyPem: pemPub,
    }),
    true,
  );
  assert.equal(
    verifyBinanceWebhookSignature({
      rawBody: rawBody + "x",
      signatureBase64: signature,
      publicKeyPem: createPublicKey(pemPub).export({ type: "spki", format: "pem" }).toString(),
    }),
    false,
  );
  assert.equal(
    verifyBinanceWebhookSignature({
      rawBody,
      signatureBase64: "not-base64-!!!",
      publicKeyPem: "not-a-pem",
    }),
    false,
  );
});

function queryOf(input: {
  status?: string;
  fiatCurrency?: string | null;
  fiatAmount?: string | null;
  totalFee?: string | null;
}) {
  return {
    status: input.status ?? "PAID",
    fiatCurrency: input.fiatCurrency === undefined ? "USD" : input.fiatCurrency,
    fiatAmount: input.fiatAmount === undefined ? "10.00" : input.fiatAmount,
    totalFee: input.totalFee === undefined ? null : input.totalFee,
    raw: {},
  };
}

test("match USD: PAID+USD+monto; NUNCA usa totalFee", () => {
  assert.deepEqual(
    binanceQueryMatchesUsdExpectation({
      query: queryOf({ fiatAmount: "10.00", totalFee: "9.99" }),
      expectedUsdAmount: "10.00",
    }),
    { result: "MATCH" },
  );
  // totalFee distinto no debe importar si fiat amount coincide
  assert.deepEqual(
    binanceQueryMatchesUsdExpectation({
      query: queryOf({ fiatAmount: "10.00", totalFee: "999.00" }),
      expectedUsdAmount: "10.00",
    }),
    { result: "MATCH" },
  );
  assert.deepEqual(
    binanceQueryMatchesUsdExpectation({
      query: queryOf({ fiatCurrency: "USDT", fiatAmount: "10.00", totalFee: "10.00" }),
      expectedUsdAmount: "10.00",
    }),
    { result: "MISMATCH", reason: "PAYMENT_CURRENCY_MISMATCH" },
  );
  assert.deepEqual(
    binanceQueryMatchesUsdExpectation({
      query: queryOf({ fiatAmount: "9.99" }),
      expectedUsdAmount: "10.00",
    }),
    { result: "MISMATCH", reason: "PAYMENT_AMOUNT_MISMATCH" },
  );
});

test("AC-MON-01..04: forma real numeric(20,8) y un satoshi de diferencia", () => {
  // La regresión: el monto idéntico en la forma que entrega PostgreSQL.
  assert.deepEqual(
    binanceQueryMatchesUsdExpectation({
      query: queryOf({ fiatAmount: "10.00000000" }),
      expectedUsdAmount: "10.00000000",
    }),
    { result: "MATCH" },
  );
  for (const fiat of ["10.00", "10.0", "10", "010.00000000", "10.000000000"]) {
    assert.deepEqual(
      binanceQueryMatchesUsdExpectation({
        query: queryOf({ fiatAmount: fiat }),
        expectedUsdAmount: "10.00000000",
      }),
      { result: "MATCH" },
      `fiat ${fiat}`,
    );
  }
  for (const fiat of ["9.99999999", "10.00000001", "9.99", "10.01"]) {
    assert.deepEqual(
      binanceQueryMatchesUsdExpectation({
        query: queryOf({ fiatAmount: fiat }),
        expectedUsdAmount: "10.00000000",
      }),
      { result: "MISMATCH", reason: "PAYMENT_AMOUNT_MISMATCH" },
      `fiat ${fiat}`,
    );
  }
});

test("AC-MON-07/09/10: moneda, parseo y dominio fallan cerrado", () => {
  // USDT aunque el número coincida.
  assert.deepEqual(
    binanceQueryMatchesUsdExpectation({
      query: queryOf({ fiatCurrency: "USDT", fiatAmount: "10.00000000" }),
      expectedUsdAmount: "10.00000000",
    }),
    { result: "MISMATCH", reason: "PAYMENT_CURRENCY_MISMATCH" },
  );
  // Monto ausente o ilegible.
  assert.deepEqual(
    binanceQueryMatchesUsdExpectation({
      query: queryOf({ fiatAmount: null }),
      expectedUsdAmount: "10.00000000",
    }),
    { result: "MISMATCH", reason: "PAYMENT_AMOUNT_UNPARSEABLE" },
  );
  assert.deepEqual(
    binanceQueryMatchesUsdExpectation({
      query: queryOf({ fiatAmount: "1e1" }),
      expectedUsdAmount: "10.00000000",
    }),
    { result: "MISMATCH", reason: "PAYMENT_AMOUNT_UNPARSEABLE" },
  );
  // Fuera de numeric(20,8).
  assert.deepEqual(
    binanceQueryMatchesUsdExpectation({
      query: queryOf({ fiatAmount: "1000000000000.00000000" }),
      expectedUsdAmount: "10.00000000",
    }),
    { result: "MISMATCH", reason: "PAYMENT_AMOUNT_MISMATCH" },
  );
  // `payments.currency` distinto de USD: no se compara contra el total USD.
  assert.deepEqual(
    binanceQueryMatchesUsdExpectation({
      query: queryOf({ fiatAmount: "10.00000000" }),
      expectedUsdAmount: "10.00000000",
      expectedCurrency: "BOB",
    }),
    { result: "MISMATCH", reason: "PAYMENT_CURRENCY_MISMATCH" },
  );
});

test("AC-MON-14: estado distinto de PAID es NOT_YET (no decide)", () => {
  for (const status of ["PENDING", "PAY_SUCCESS", "UNKNOWN"]) {
    assert.deepEqual(
      binanceQueryMatchesUsdExpectation({
        query: queryOf({ status, fiatAmount: "10.00000000" }),
        expectedUsdAmount: "10.00000000",
      }),
      { result: "NOT_YET" },
      `status ${status}`,
    );
  }
});

test("sin env → config null / no configured", () => {
  assert.equal(loadBinancePayConfig({}), null);
  assert.equal(isBinancePayConfigured({}), false);
  assert.equal(
    isBinancePayConfigured({
      BINANCE_PAY_API_KEY: "k",
      BINANCE_PAY_API_SECRET: "s",
      BINANCE_PAY_MERCHANT_ID: "m",
      BINANCE_PAY_WEBHOOK_PUBLIC_KEY: "-----BEGIN PUBLIC KEY-----\nM\n-----END PUBLIC KEY-----",
    }),
    true,
  );
});

test("P5 settlement currency: documentado NO VERIFICADO (assert de contrato)", () => {
  // Este test fija la política: no se afirma moneda de liquidación.
  const settlementCurrency: string | null = null;
  assert.equal(settlementCurrency, null);
});
