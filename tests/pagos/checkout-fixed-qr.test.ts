/**
 * U7 — checkout con QR fijo (`binance_pay`/`fixed_qr`): snapshot, vista pública
 * `fixedQr`, URL determinística de Cloudinary, cache de versión vigente y
 * no exposición de `raw_confirmation` crudo (AC-PC-19/21/29).
 */
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { after, test } from "node:test";
import type { Pool, PoolClient } from "pg";
import {
  ensureSchemaOnce,
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
  withTestTransaction,
} from "../../scripts/pg-test-harness.mjs";
import { startOrderPayment } from "../../src/features/checkout/lib/order-payment.ts";
import { readLastPayment } from "../../src/features/checkout/lib/order-read.ts";
import { fixedQrViewFromSnapshot } from "../../src/features/checkout/lib/fixed-qr-view.ts";
import { generateOpaqueToken } from "../../src/lib/tokens/opaque-token.ts";
import {
  PAYMENT_QR_CACHE_TTL_MS,
  PaymentQrCache,
  clearPublishedPaymentQrCache,
  getCachedPublishedPaymentQr,
  invalidatePublishedPaymentQr,
} from "../../src/features/payments/application/published-payment-qr-cache.ts";
import { resolveBinancePayCheckoutAvailability } from "../../src/features/payments/lib/start-payment.ts";

const CLOUDINARY_ENV = {
  CLOUDINARY_CLOUD_NAME: "demo-cloud",
  CLOUDINARY_API_KEY: "cloud-key",
  CLOUDINARY_API_SECRET: "cloud-secret",
};

// S1: fixed_qr exige credenciales SAPI completas (fail-closed).
const SAPI_ENV = {
  BINANCE_SAPI_API_KEY: "sapi-key",
  BINANCE_SAPI_API_SECRET: "sapi-secret",
};

const FIXED_QR_ENV = { ...CLOUDINARY_ENV, ...SAPI_ENV };

async function withEnvAsync<T>(
  vars: Record<string, string | undefined>,
  fn: () => Promise<T>,
): Promise<T> {
  const previous = new Map<string, string | undefined>();
  for (const [key, value] of Object.entries(vars)) {
    previous.set(key, process.env[key]);
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  try {
    return await fn();
  } finally {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

let sharedPool: Pool | null = null;

async function testPool(): Promise<Pool> {
  if (!isHappyPathAvailable()) throw new Error("playnex_test no disponible");
  if (!sharedPool) {
    const url = resolveTestDatabaseUrl();
    assert.ok(url);
    ensureSchemaOnce(url);
    sharedPool = await openHarnessPool(url);
  }
  return sharedPool;
}

after(async () => {
  clearPublishedPaymentQrCache();
  if (sharedPool) await sharedPool.end();
});

function savepointPool(c: PoolClient): {
  connect: () => Promise<PoolClient>;
  query: PoolClient["query"];
} {
  const wrapper = {
    query: (text: string, params?: unknown[]) => {
      if (text === "BEGIN") return c.query("SAVEPOINT checkout_fixed_qr");
      if (text === "COMMIT") return c.query("RELEASE SAVEPOINT checkout_fixed_qr");
      if (text === "ROLLBACK") return c.query("ROLLBACK TO SAVEPOINT checkout_fixed_qr");
      return c.query(text, params);
    },
    release: () => {},
  };
  return {
    connect: async () => wrapper as unknown as PoolClient,
    query: ((text: string, params?: unknown[]) => c.query(text, params)) as PoolClient["query"],
  };
}

async function seedOrder(
  c: PoolClient,
  opts?: { status?: string; total?: string },
): Promise<{ orderId: string; token: string }> {
  const { plaintext, hash } = generateOpaqueToken();
  const result = await c.query<{ id: string }>(
    `INSERT INTO orders (
       user_id, guest_email, buyer_type, access_token_hash, status,
       currency, subtotal, discount_total, total, expires_at, created_ip,
       price_audience, fx_rate_to_bob
     ) VALUES (
       NULL, 'guest@test.local', 'guest', $1, $2,
       'USD', $3::numeric, 0, $3::numeric, now() + interval '20 minutes', NULL,
       'client', 6.960000
     ) RETURNING id`,
    [hash, opts?.status ?? "pending_payment", opts?.total ?? "10.00"],
  );
  return { orderId: result.rows[0]!.id, token: plaintext };
}

async function seedQrVersion(
  c: PoolClient,
  opts: { version: number; status: "draft" | "published" | "archived" },
): Promise<void> {
  const user = await c.query<{ id: string }>(
    `INSERT INTO users (email, password_hash, role)
     VALUES ($1, 'x', 'admin') RETURNING id`,
    [`qr-${randomUUID()}@example.com`],
  );
  const sha = createHash("sha256").update(`qr-v${opts.version}`).digest();
  await c.query(
    `INSERT INTO payment_qr_versions
      (method_code, version, status, public_id, format, width, height, bytes, sha256, created_by, published_by, published_at)
     VALUES ('binance_pay', $1, $2, $3, 'png', 512, 512, 1024, $4, $5, $5, now())`,
    [
      opts.version,
      opts.status,
      `payments/qr-v${opts.version}`,
      sha,
      user.rows[0]!.id,
    ],
  );
}

test("U7: fixedQrViewFromSnapshot deriva solo campos seguros y URL determinística", () => {
  const raw = {
    mode: "fixed_qr",
    qrVersionId: "00000000-0000-0000-0000-000000000001",
    version: 2,
    publicId: "payments/qr-v2",
    format: "png",
    sha256: "a".repeat(64),
    extraSecret: "no-debe-salir",
  };
  const view = fixedQrViewFromSnapshot(raw, CLOUDINARY_ENV);
  assert.deepEqual(view, {
    version: 2,
    publicId: "payments/qr-v2",
    format: "png",
    sha256: "a".repeat(64),
    src: "https://res.cloudinary.com/demo-cloud/image/upload/f_auto,q_auto/v2/payments/qr-v2.png",
  });
  assert.equal(Object.keys(view!).includes("qrVersionId"), false);
  assert.equal(JSON.stringify(view).includes("extraSecret"), false);

  assert.equal(fixedQrViewFromSnapshot({ ...raw, mode: "api" }, CLOUDINARY_ENV), null);
  assert.equal(fixedQrViewFromSnapshot({ ...raw, format: "webp" }, CLOUDINARY_ENV), null);
  assert.equal(fixedQrViewFromSnapshot({ ...raw, publicId: "../evil" }, CLOUDINARY_ENV), null);
  assert.equal(fixedQrViewFromSnapshot({ ...raw, version: 0 }, CLOUDINARY_ENV), null);
  assert.equal(fixedQrViewFromSnapshot({ ...raw, sha256: "zz" }, CLOUDINARY_ENV), null);
  assert.equal(fixedQrViewFromSnapshot(raw, {}), null);
  assert.equal(fixedQrViewFromSnapshot(null, CLOUDINARY_ENV), null);
});

test("U7: cache de QR publicado TTL ≤ 30s, 1 query cold, invalidación y vencimiento", async () => {
  assert.ok(PAYMENT_QR_CACHE_TTL_MS <= 30_000);
  let now = 1_000;
  const clock = { now: () => now };
  const cache = new PaymentQrCache({ ttlMs: 999_999, clock });
  assert.equal(cache.ttlMs, 30_000);

  let calls = 0;
  const row = {
    id: "qr-1",
    version: 1,
    public_id: "payments/qr-v1",
    format: "png",
    sha256: "b".repeat(64),
  };
  const db = {
    query: async () => {
      calls += 1;
      return { rows: calls === 1 ? [row] : [] };
    },
  };

  const cold = await getCachedPublishedPaymentQr("binance_pay", { db, cache, clock });
  assert.equal(cold?.version, 1);
  assert.equal(calls, 1);

  const warm = await getCachedPublishedPaymentQr("binance_pay", { db, cache, clock });
  assert.equal(warm?.version, 1);
  assert.equal(calls, 1);

  now += 29_999;
  await getCachedPublishedPaymentQr("binance_pay", { db, cache, clock });
  assert.equal(calls, 1);

  now += 1;
  const afterTtl = await getCachedPublishedPaymentQr("binance_pay", { db, cache, clock });
  assert.equal(afterTtl, null);
  assert.equal(calls, 2);

  invalidatePublishedPaymentQr("binance_pay", cache);
  await getCachedPublishedPaymentQr("binance_pay", { db, cache, clock });
  assert.equal(calls, 3);
});

test("U7: startOrderPayment fixed_qr guarda snapshot y payment view expone fixedQr sin raw_confirmation", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  clearPublishedPaymentQrCache();
  await withTestTransaction(await testPool(), async (c) => {
    await c.query(
      `INSERT INTO payment_methods (code, display_name, currency, is_enabled)
       VALUES ('binance_pay', 'Binance Pay', 'USDT', true)
       ON CONFLICT (code) DO UPDATE SET is_enabled = true`,
    );
    await c.query(
      `UPDATE payment_qr_versions SET status = 'archived', archived_at = now() WHERE method_code = 'binance_pay' AND status = 'published'`,
    );
    await seedQrVersion(c, { version: 1, status: "published" });
    const { orderId, token } = await seedOrder(c);

    try {
      await withEnvAsync(FIXED_QR_ENV, async () => {
        const payment = await startOrderPayment(
          { pool: savepointPool(c) },
          { token, methodCode: "binance_pay", correlationId: randomUUID() },
        );

        assert.equal(payment.methodCode, "binance_pay");
        assert.equal(payment.displayPayload, null);
        assert.equal(payment.checkoutUrl, null);
        assert.deepEqual(payment.fixedQr, {
          version: 1,
          publicId: "payments/qr-v1",
          format: "png",
          sha256: createHash("sha256").update("qr-v1").digest("hex"),
          src: "https://res.cloudinary.com/demo-cloud/image/upload/f_auto,q_auto/v1/payments/qr-v1.png",
        });
        assert.equal(
          Object.keys(payment).includes("raw_confirmation"),
          false,
        );

        const snapshot = await c.query<{ raw_confirmation: Record<string, unknown> }>(
          `SELECT raw_confirmation FROM payments WHERE id = $1`,
          [payment.paymentId],
        );
        assert.equal(snapshot.rows[0]!.raw_confirmation.mode, "fixed_qr");
        assert.equal(snapshot.rows[0]!.raw_confirmation.version, 1);

        const read = await readLastPayment(
          { query: ((text: string, params?: unknown[]) => c.query(text, params)) as PoolClient["query"] },
          orderId,
        );
        assert.deepEqual(read?.fixedQr, payment.fixedQr);
      });
    } finally {
      clearPublishedPaymentQrCache();
    }
  });
});

test("U7: nueva carga toma la versión vigente (v2) y el pago viejo conserva su snapshot (v1)", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  clearPublishedPaymentQrCache();
  await withTestTransaction(await testPool(), async (c) => {
    await c.query(
      `INSERT INTO payment_methods (code, display_name, currency, is_enabled)
       VALUES ('binance_pay', 'Binance Pay', 'USDT', true)
       ON CONFLICT (code) DO UPDATE SET is_enabled = true`,
    );
    await c.query(
      `UPDATE payment_qr_versions SET status = 'archived', archived_at = now() WHERE method_code = 'binance_pay' AND status = 'published'`,
    );
    await seedQrVersion(c, { version: 1, status: "published" });
    const firstOrder = await seedOrder(c);

    try {
      await withEnvAsync(FIXED_QR_ENV, async () => {
        const firstPayment = await startOrderPayment(
          { pool: savepointPool(c) },
          { token: firstOrder.token, methodCode: "binance_pay", correlationId: randomUUID() },
        );
        assert.equal(firstPayment.fixedQr?.version, 1);

        // Simula publicación de v2 (U5): archiva v1 e invalida caché.
        await c.query(
          `UPDATE payment_qr_versions SET status = 'archived', archived_at = now()
            WHERE method_code = 'binance_pay' AND status = 'published'`,
        );
        await seedQrVersion(c, { version: 2, status: "published" });
        invalidatePublishedPaymentQr("binance_pay");

        const availability = await resolveBinancePayCheckoutAvailability(c, FIXED_QR_ENV);
        assert.equal(availability.fixedQr?.version, 2);

        const secondOrder = await seedOrder(c);
        const secondPayment = await startOrderPayment(
          { pool: savepointPool(c) },
          { token: secondOrder.token, methodCode: "binance_pay", correlationId: randomUUID() },
        );
        assert.equal(secondPayment.fixedQr?.version, 2);
        assert.equal(
          secondPayment.fixedQr?.src,
          "https://res.cloudinary.com/demo-cloud/image/upload/f_auto,q_auto/v2/payments/qr-v2.png",
        );

        // El primer pago mantiene su versión iniciada aunque la vigente sea v2.
        const oldPayment = await readLastPayment(
          { query: ((text: string, params?: unknown[]) => c.query(text, params)) as PoolClient["query"] },
          firstOrder.orderId,
        );
        assert.equal(oldPayment?.fixedQr?.version, 1);
        assert.equal(
          oldPayment?.fixedQr?.src,
          "https://res.cloudinary.com/demo-cloud/image/upload/f_auto,q_auto/v1/payments/qr-v1.png",
        );
      });
    } finally {
      clearPublishedPaymentQrCache();
    }
  });
});

test("U7: binance fixed_qr sigue disponible sin credenciales merchant API si hay QR + Cloudinary + SAPI", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  clearPublishedPaymentQrCache();
  await withTestTransaction(await testPool(), async (c) => {
    await c.query(`DELETE FROM payment_method_credentials WHERE method_code = 'binance_pay'`);
    await c.query(
      `UPDATE payment_qr_versions SET status = 'archived', archived_at = now() WHERE method_code = 'binance_pay' AND status = 'published'`,
    );
    await seedQrVersion(c, { version: 1, status: "published" });
    try {
      const availability = await withEnvAsync(
        { ...FIXED_QR_ENV, PLAYNEX_DATA_KEYRING: undefined },
        () => resolveBinancePayCheckoutAvailability(c, FIXED_QR_ENV),
      );
      assert.equal(availability.mode, "fixed_qr");
      assert.equal(availability.available, true);
      assert.equal(availability.resolvedCredentials, null);
    } finally {
      clearPublishedPaymentQrCache();
    }
  });
});

test("S1: binance fixed_qr queda no disponible sin credenciales SAPI (fail-closed)", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  clearPublishedPaymentQrCache();
  await withTestTransaction(await testPool(), async (c) => {
    await c.query(
      `UPDATE payment_qr_versions SET status = 'archived', archived_at = now() WHERE method_code = 'binance_pay' AND status = 'published'`,
    );
    await seedQrVersion(c, { version: 1, status: "published" });
    try {
      const availability = await withEnvAsync(
        {
          ...CLOUDINARY_ENV,
          BINANCE_SAPI_API_KEY: undefined,
          BINANCE_SAPI_API_SECRET: undefined,
        },
        () =>
          resolveBinancePayCheckoutAvailability(c, {
            ...CLOUDINARY_ENV,
          }),
      );
      assert.equal(availability.mode, "fixed_qr");
      assert.equal(availability.available, false);
      assert.equal(availability.fixedQr?.version, 1);
    } finally {
      clearPublishedPaymentQrCache();
    }
  });
});
