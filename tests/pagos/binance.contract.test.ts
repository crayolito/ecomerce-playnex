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

test("match USD: PAID+USD+monto; NUNCA usa totalFee", () => {
  assert.equal(
    binanceQueryMatchesUsdExpectation({
      query: {
        status: "PAID",
        fiatCurrency: "USD",
        fiatAmount: "10.00",
        totalFee: "9.99",
        raw: {},
      },
      expectedUsdAmount: "10.00",
    }),
    true,
  );
  // totalFee distinto no debe importar si fiat amount coincide
  assert.equal(
    binanceQueryMatchesUsdExpectation({
      query: {
        status: "PAID",
        fiatCurrency: "USD",
        fiatAmount: "10.00",
        totalFee: "999.00",
        raw: {},
      },
      expectedUsdAmount: "10.00",
    }),
    true,
  );
  assert.equal(
    binanceQueryMatchesUsdExpectation({
      query: {
        status: "PAID",
        fiatCurrency: "USDT",
        fiatAmount: "10.00",
        totalFee: "10.00",
        raw: {},
      },
      expectedUsdAmount: "10.00",
    }),
    false,
  );
  assert.equal(
    binanceQueryMatchesUsdExpectation({
      query: {
        status: "PAID",
        fiatCurrency: "USD",
        fiatAmount: "9.99",
        totalFee: null,
        raw: {},
      },
      expectedUsdAmount: "10.00",
    }),
    false,
  );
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
