/**
 * U2 — transición Binance env→DB, matriz DB×env×keyring y disponibilidad E1.
 */
import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { after, test } from "node:test";
import type { Pool, PoolClient } from "pg";
import {
  ensureSchemaOnce,
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
  withTestTransaction,
} from "../../scripts/pg-test-harness.mjs";
import {
  PAYMENT_METHOD_DISABLED,
} from "../../src/lib/errors/codes.ts";
import { sealPaymentSecret } from "../../src/lib/crypto/payment-secret.ts";
import {
  resolveBinancePayCheckoutAvailability,
  startPaymentInTx,
} from "../../src/features/payments/lib/start-payment.ts";
import { resolveBinancePayCredentials } from "../../src/features/payments/application/resolve-payment-credentials.ts";
import { resolveCheckoutMode } from "../../src/features/payments/domain/method-registry.ts";
import { binanceQueryMatchesUsdExpectation } from "../../src/features/payments/lib/binance-client.ts";
import { clearPaymentCredentialsCache } from "../../src/features/payments/application/payment-credentials-cache.ts";
import { clearPublishedPaymentQrCache } from "../../src/features/payments/application/published-payment-qr-cache.ts";

function makeKeyring(): string {
  return Buffer.concat([
    Buffer.from([1]),
    Buffer.from([1]),
    randomBytes(32),
  ]).toString("base64");
}

function withEnv<T>(vars: Record<string, string | undefined>, fn: () => T): T {
  const prev: Record<string, string | undefined> = {};
  for (const key of Object.keys(vars)) {
    prev[key] = process.env[key];
    if (vars[key] === undefined) delete process.env[key];
    else process.env[key] = vars[key];
  }
  try {
    return fn();
  } finally {
    for (const key of Object.keys(vars)) {
      if (prev[key] === undefined) delete process.env[key];
      else process.env[key] = prev[key];
    }
  }
}


async function withEnvAsync<T>(
  vars: Record<string, string | undefined>,
  fn: () => Promise<T>,
): Promise<T> {
  const prev: Record<string, string | undefined> = {};
  for (const key of Object.keys(vars)) {
    prev[key] = process.env[key];
    if (vars[key] === undefined) delete process.env[key];
    else process.env[key] = vars[key];
  }
  try {
    return await fn();
  } finally {
    clearPublishedPaymentQrCache();
    for (const key of Object.keys(vars)) {
      if (prev[key] === undefined) delete process.env[key];
      else process.env[key] = prev[key];
    }
  }
}

const ENV_A = {
  BINANCE_PAY_API_KEY: "env-a-key",
  BINANCE_PAY_API_SECRET: "env-a-secret",
  BINANCE_PAY_MERCHANT_ID: "env-a-merchant",
  BINANCE_PAY_WEBHOOK_PUBLIC_KEY: "env-a-pub",
  BINANCE_PAY_BASE_URL: "https://env-a.invalid",
};

const DB_VALUES: Record<string, string> = {
  api_key: "db-key-1234",
  api_secret: "db-secret-5678",
  merchant_id: "db-merchant-90",
  webhook_public_key: "db-pub-abcdef",
  base_url: "https://db.invalid",
};

const CLOUDINARY_ENV = {
  CLOUDINARY_CLOUD_NAME: "demo-cloud",
  CLOUDINARY_API_KEY: "cloud-key",
  CLOUDINARY_API_SECRET: "cloud-secret",
  BINANCE_SAPI_API_KEY: "sapi-key",
  BINANCE_SAPI_API_SECRET: "sapi-secret",
};

test("S2: startPaymentInTx no muta payment_methods ante fallo/transient", () => {
  const source = readFileSync(
    new URL("../../src/features/payments/lib/start-payment.ts", import.meta.url),
    "utf8",
  );
  assert.equal(/UPDATE\s+payment_methods/i.test(source), false);
});

const PAYMENT_ENV_KEYS = [
  ...Object.keys(ENV_A),
  ...Object.keys(CLOUDINARY_ENV),
  "BINANCE_PAY_API_MODE",
  "PLAYNEX_DATA_KEYRING",
];

function cleanEnv(extra: Record<string, string | undefined> = {}): Record<string, string | undefined> {
  const out: Record<string, string | undefined> = {};
  for (const key of PAYMENT_ENV_KEYS) out[key] = undefined;
  return { ...out, ...extra };
}

async function seedCredentials(
  client: PoolClient,
  keyring: string,
  values: Record<string, string> = DB_VALUES,
): Promise<void> {
  await client.query(
    `INSERT INTO payment_methods (code, display_name, currency, is_enabled)
     VALUES ('binance_pay', 'Binance Pay', 'USDT', true) ON CONFLICT (code) DO NOTHING`,
  );
  await client.query(
    `DELETE FROM payment_method_credentials WHERE method_code = 'binance_pay'`,
  );
  for (const [fieldKey, plaintext] of Object.entries(values)) {
    const sealed = withEnv({ PLAYNEX_DATA_KEYRING: keyring }, () =>
      sealPaymentSecret(plaintext, { methodCode: "binance_pay", fieldKey }),
    );
    assert.equal(sealed.ok, true);
    if (!sealed.ok) continue;
    await client.query(
      `INSERT INTO payment_method_credentials (method_code, field_key, value_enc)
       VALUES ('binance_pay', $1, $2)`,
      [fieldKey, sealed.blob],
    );
  }
}

async function seedPublishedQr(
  client: PoolClient,
  opts: { version?: number; methodCode?: string } = {},
): Promise<{ version: number }> {
  const version = opts.version ?? 1;
  const methodCode = opts.methodCode ?? "binance_pay";
  await client.query(
    `INSERT INTO payment_methods (code, display_name, currency, is_enabled)
     VALUES ($1, $1, 'USDT', true) ON CONFLICT (code) DO NOTHING`,
    [methodCode],
  );
  const user = await client.query<{ id: string }>(
    `INSERT INTO users (email, password_hash, role)
     VALUES ($1, 'x', 'admin') RETURNING id`,
    [`qr-${randomUUID()}@example.com`],
  );
  await client.query(
    `INSERT INTO payment_qr_versions
      (method_code, version, status, public_id, format, width, height, bytes, sha256, created_by, published_by, published_at)
     VALUES ($1, $2, 'published', 'payments/qr-test', 'png', 512, 512, 100, $3, $4, $4, now())`,
    [methodCode, version, createHash("sha256").update(`qr-${version}`).digest(), user.rows[0]!.id],
  );
  return { version };
}

async function seedOrder(client: PoolClient): Promise<{ orderId: string }> {
  const hash = createHash("sha256").update(randomUUID()).digest();
  const res = await client.query<{ id: string }>(
    `INSERT INTO orders (
       user_id, guest_email, buyer_type, access_token_hash, status,
       currency, subtotal, discount_total, total, expires_at,
       price_audience, fx_rate_to_bob
     ) VALUES (
       NULL, $1, 'guest', $2, 'pending_payment',
       'USD', 10, 0, 10, now() + interval '20 minutes',
       'client', 6.960000
     ) RETURNING id`,
    [`guest-${randomUUID().slice(0, 8)}@example.com`, hash],
  );
  return { orderId: res.rows[0]!.id };
}

const available = isHappyPathAvailable();
const dbTest = available ? test : test.skip;
let sharedPool: Pool | null = null;

async function testPool(): Promise<Pool> {
  if (!sharedPool) {
    const url = resolveTestDatabaseUrl();
    assert.ok(url);
    ensureSchemaOnce(url);
    sharedPool = await openHarnessPool(url);
  }
  return sharedPool;
}

after(async () => {
  if (sharedPool) await sharedPool.end();
});

test("AC-PC-22: binanceQueryMatchesUsdExpectation conserva su contrato actual intacto", () => {
  assert.deepEqual(
    binanceQueryMatchesUsdExpectation({
      query: {
        status: "PAID",
        fiatCurrency: "USD",
        fiatAmount: "10.00000000",
        totalFee: "999.00",
        raw: {},
      },
      expectedUsdAmount: "10.00000000",
    }),
    { result: "MATCH" },
  );
  assert.deepEqual(
    binanceQueryMatchesUsdExpectation({
      query: {
        status: "PAID",
        fiatCurrency: "USDT",
        fiatAmount: "10.00000000",
        totalFee: null,
        raw: {},
      },
      expectedUsdAmount: "10.00000000",
    }),
    { result: "MISMATCH", reason: "PAYMENT_CURRENCY_MISMATCH" },
  );
});

test("U2: modo por defecto fixed_qr; flag api no activa con allowApiMode=false", () => {
  assert.equal(resolveCheckoutMode("binance_pay", {}), "fixed_qr");
  assert.equal(
    resolveCheckoutMode("binance_pay", { BINANCE_PAY_API_MODE: "api" }),
    "fixed_qr",
  );
});

dbTest("U2: matriz DB×env×keyring (completa gana, incompleta fallback, roto fail-closed)", async () => {
  const pool = await testPool();
  const keyring = makeKeyring();
  await withTestTransaction(pool, async (client) => {
    // DB completa gana e ignora env.
    await seedCredentials(client, keyring);
    const fromDb = await withEnvAsync(
      cleanEnv({ PLAYNEX_DATA_KEYRING: keyring, ...ENV_A }),
      () => resolveBinancePayCredentials({ db: client, env: ENV_A }),
    );
    assert.equal(fromDb.source, "database");
    assert.equal(fromDb.values?.apiKey, DB_VALUES.api_key);
    assert.equal(fromDb.values?.baseUrl, DB_VALUES.base_url);

    // DB incompleta → fallback env.
    await client.query(
      `DELETE FROM payment_method_credentials
        WHERE method_code = 'binance_pay' AND field_key <> 'api_key'`,
    );
    const fromEnv = await withEnvAsync(cleanEnv({ PLAYNEX_DATA_KEYRING: keyring }), () =>
      resolveBinancePayCredentials({ db: client, env: ENV_A }),
    );
    assert.equal(fromEnv.source, "environment");
    assert.equal(fromEnv.values?.apiKey, ENV_A.BINANCE_PAY_API_KEY);

    const missing = await withEnvAsync(cleanEnv({ PLAYNEX_DATA_KEYRING: keyring }), () =>
      resolveBinancePayCredentials({ db: client, env: {} }),
    );
    assert.equal(missing.source, "missing");
    assert.equal(missing.values, null);

    // DB con filas y keyring ausente/corrupto → unavailable sin fallback a env.
    await seedCredentials(client, keyring);
    const noKeyring = await withEnvAsync(cleanEnv({ PLAYNEX_DATA_KEYRING: undefined }), () =>
      resolveBinancePayCredentials({ db: client, env: ENV_A }),
    );
    assert.equal(noKeyring.source, "unavailable");
    assert.equal(noKeyring.values, null);
    assert.equal(noKeyring.error, "CONFIG_MISSING");

    const corrupt = await withEnvAsync(cleanEnv({ PLAYNEX_DATA_KEYRING: "bad" }), () =>
      resolveBinancePayCredentials({ db: client, env: ENV_A }),
    );
    assert.equal(corrupt.source, "unavailable");
    assert.equal(corrupt.error, "KEYRING_INVALID");

    const wrong = await withEnvAsync(cleanEnv({ PLAYNEX_DATA_KEYRING: makeKeyring() }), () =>
      resolveBinancePayCredentials({ db: client, env: ENV_A }),
    );
    assert.equal(wrong.source, "unavailable");

    // DB vacía + env completo.
    await client.query(`DELETE FROM payment_method_credentials WHERE method_code = 'binance_pay'`);
    const emptyDb = await withEnvAsync(cleanEnv({ PLAYNEX_DATA_KEYRING: keyring }), () =>
      resolveBinancePayCredentials({ db: client, env: ENV_A }),
    );
    assert.equal(emptyDb.source, "environment");
  });
});

dbTest("U2: disponibilidad E1 fixed_qr×QR×Cloudinary y api×5 credenciales", async () => {
  const pool = await testPool();
  const keyring = makeKeyring();
  await withTestTransaction(pool, async (client) => {
    await seedCredentials(client, keyring);
    await withEnvAsync(cleanEnv({ PLAYNEX_DATA_KEYRING: keyring }), async () => {
      const noQr = await resolveBinancePayCheckoutAvailability(client, CLOUDINARY_ENV);
      assert.equal(noQr.mode, "fixed_qr");
      assert.equal(noQr.available, false);
      assert.equal(noQr.fixedQr, null);

      await seedPublishedQr(client);
      const fixedAvailable = await resolveBinancePayCheckoutAvailability(client, CLOUDINARY_ENV);
      assert.equal(fixedAvailable.available, true);
      assert.equal(fixedAvailable.fixedQr?.version, 1);
      assert.equal(fixedAvailable.resolvedCredentials, null);

      const noCloud = await resolveBinancePayCheckoutAvailability(client, {});
      assert.equal(noCloud.available, false);

      const apiComplete = await resolveBinancePayCheckoutAvailability(client, {}, { mode: "api" });
      assert.equal(apiComplete.mode, "api");
      assert.equal(apiComplete.available, true);

      await client.query(
        `DELETE FROM payment_method_credentials
          WHERE method_code = 'binance_pay' AND field_key = 'base_url'`,
      );
      clearPaymentCredentialsCache();
      const apiIncomplete = await resolveBinancePayCheckoutAvailability(client, {}, { mode: "api" });
      assert.equal(apiIncomplete.available, false);

      // fixed_qr no exige credenciales merchant (sí SAPI): sigue disponible.
      const fixedWithoutCreds = await resolveBinancePayCheckoutAvailability(client, CLOUDINARY_ENV);
      assert.equal(fixedWithoutCreds.available, true);

      // S1: sin credenciales SAPI completas, fixed_qr falla cerrado.
      const fixedWithoutSapi = await resolveBinancePayCheckoutAvailability(client, {
        CLOUDINARY_CLOUD_NAME: "demo-cloud",
        CLOUDINARY_API_KEY: "cloud-key",
        CLOUDINARY_API_SECRET: "cloud-secret",
      });
      assert.equal(fixedWithoutSapi.available, false);
    });
  });
});

dbTest("U2/U7: startPaymentInTx fail-closed sin QR y snapshot fixed_qr con QR", async () => {
  const pool = await testPool();
  const keyring = makeKeyring();
  await withTestTransaction(pool, async (client) => {
    await client.query(
      `INSERT INTO payment_methods (code, display_name, currency, is_enabled)
       VALUES ('binance_pay', 'Binance Pay', 'USDT', true) ON CONFLICT (code) DO UPDATE SET is_enabled = true`,
    );
    await client.query(`DELETE FROM payment_qr_versions WHERE method_code = 'binance_pay'`);
    const { orderId } = await seedOrder(client);
    const base = {
      orderId,
      methodCode: "binance_pay" as const,
      amount: "10.00",
      currency: "USD" as const,
      userId: null,
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
      publicCode: "ORD-TEST",
      buyerType: "guest" as const,
      priceAudience: "client" as const,
      fxRateToBob: "6.960000",
      correlationId: "corr-transition",
    };

    const env = { ...CLOUDINARY_ENV };
    const disabled = await withEnvAsync(cleanEnv({ PLAYNEX_DATA_KEYRING: keyring }), () =>
      startPaymentInTx(client, base, env),
    );
    assert.deepEqual(disabled, { ok: false, code: PAYMENT_METHOD_DISABLED, retryable: false });
    const methodRow = await client.query<{ is_enabled: boolean }>(
      `SELECT is_enabled FROM payment_methods WHERE code = 'binance_pay'`,
    );
    assert.equal(
      methodRow.rows[0]!.is_enabled,
      true,
      "un fallo de disponibilidad no deshabilita el método en BD",
    );
    const paymentsAfterDisable = await client.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM payments WHERE order_id = $1`,
      [orderId],
    );
    assert.equal(paymentsAfterDisable.rows[0]!.count, "0");

    // Con QR published + Cloudinary + credenciales SAPI y SIN credenciales merchant → crea pago y snapshot.
    await seedPublishedQr(client, { version: 2 });
    const created = await withEnvAsync(cleanEnv({ PLAYNEX_DATA_KEYRING: keyring }), () =>
      startPaymentInTx(client, base, env),
    );
    assert.deepEqual(created, { ok: true, providerRef: null });
    const pay = await client.query<{ raw_confirmation: Record<string, unknown> | null }>(
      `SELECT raw_confirmation FROM payments WHERE order_id = $1`,
      [orderId],
    );
    assert.equal(pay.rows[0]!.raw_confirmation?.mode, "fixed_qr");
    assert.equal(pay.rows[0]!.raw_confirmation?.version, 2);
    assert.equal(typeof pay.rows[0]!.raw_confirmation?.sha256, "string");
  });
});
