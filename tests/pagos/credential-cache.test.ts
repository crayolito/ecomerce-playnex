/**
 * U2 — caché en memoria de credenciales: TTL, hit sin query e invalidación.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  PAYMENT_CREDENTIALS_TTL_MS,
  PaymentCredentialsCache,
  clearPaymentCredentialsCache,
  getCachedPaymentCredentials,
  invalidatePaymentCredentials,
} from "../../src/features/payments/application/payment-credentials-cache.ts";

const ENV = {
  BINANCE_PAY_API_KEY: "env-key",
  BINANCE_PAY_API_SECRET: "env-secret",
  BINANCE_PAY_MERCHANT_ID: "env-merchant",
  BINANCE_PAY_WEBHOOK_PUBLIC_KEY: "env-pub",
  BINANCE_PAY_BASE_URL: "https://example.invalid",
};

function makeClock() {
  let t = 1_000;
  return {
    now: () => t,
    advance: (ms: number) => {
      t += ms;
    },
  };
}

function makeDb(rows: Array<{ field_key: string; value_enc: Buffer }>) {
  let calls = 0;
  return {
    db: {
      query: async () => {
        calls += 1;
        return { rows, rowCount: rows.length, command: "SELECT", oid: 0, fields: [] };
      },
    },
    calls: () => calls,
  };
}

test("U2: TTL máximo es ≤ 30s", () => {
  assert.ok(PAYMENT_CREDENTIALS_TTL_MS <= 30_000);
  const cache = new PaymentCredentialsCache({ ttlMs: 999_999 });
  assert.equal(cache.ttlMs, 30_000);
});

test("U2: cache hit no consulta BD; TTL vence; invalidación fuerza lectura", async () => {
  const clock = makeClock();
  const cache = new PaymentCredentialsCache({ ttlMs: 30_000, clock });
  const fake = makeDb([]);

  const first = await getCachedPaymentCredentials("binance_pay", {
    db: fake.db,
    env: ENV,
    cache,
    clock,
  });
  assert.equal(first.source, "environment");
  assert.equal(fake.calls(), 1);

  clock.advance(29_999);
  const hit = await getCachedPaymentCredentials("binance_pay", {
    db: fake.db,
    env: ENV,
    cache,
    clock,
  });
  assert.equal(hit.source, "environment");
  assert.equal(fake.calls(), 1);

  clock.advance(1);
  await getCachedPaymentCredentials("binance_pay", { db: fake.db, env: ENV, cache, clock });
  assert.equal(fake.calls(), 2);

  invalidatePaymentCredentials("binance_pay", cache);
  await getCachedPaymentCredentials("binance_pay", { db: fake.db, env: ENV, cache, clock });
  assert.equal(fake.calls(), 3);

  clearPaymentCredentialsCache(cache);
  await getCachedPaymentCredentials("binance_pay", { db: fake.db, env: ENV, cache, clock });
  assert.equal(fake.calls(), 4);
});

test("U2: unavailable no se cachea; cache por method_code; ttl 0 desactiva", async () => {
  const clock = makeClock();
  const cache = new PaymentCredentialsCache({ ttlMs: 30_000, clock });
  let fail = true;
  let calls = 0;
  const db = {
    query: async () => {
      calls += 1;
      if (fail) throw new Error("db down");
      return { rows: [], rowCount: 0, command: "SELECT", oid: 0, fields: [] };
    },
  };
  const unavailable = await getCachedPaymentCredentials("binance_pay", { db, env: ENV, cache, clock });
  assert.equal(unavailable.source, "unavailable");
  fail = false;
  const recovered = await getCachedPaymentCredentials("binance_pay", { db, env: ENV, cache, clock });
  assert.equal(recovered.source, "environment");
  assert.equal(calls, 2);

  cache.set("qr_bob", { methodCode: "qr_bob", source: "missing", values: null }, clock);
  assert.equal(cache.get("binance_pay", clock)?.source, "environment");
  assert.equal(cache.get("qr_bob", clock)?.source, "missing");

  const disabled = new PaymentCredentialsCache({ ttlMs: 0, clock });
  disabled.set("binance_pay", recovered, clock);
  assert.equal(disabled.get("binance_pay", clock), null);
});
