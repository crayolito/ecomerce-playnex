import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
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
  createOrder,
  type CreateOrderDeps,
} from "../../src/features/checkout/lib/create-order.ts";
import { loadOrderCurrencyRail } from "../../src/features/checkout/lib/order-currency-rail.ts";
import {
  expireOrder,
  sweepExpireJobs,
} from "../../src/features/checkout/lib/expire-order.ts";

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

function savepointPool(c: PoolClient): CreateOrderDeps["pool"] {
  const wrapper = {
    query: (text: string, params?: unknown[]) => {
      if (text === "BEGIN") return c.query("SAVEPOINT checkout_expire");
      if (text === "COMMIT") return c.query("RELEASE SAVEPOINT checkout_expire");
      if (text === "ROLLBACK") return c.query("ROLLBACK TO SAVEPOINT checkout_expire");
      return c.query(text, params);
    },
    release: () => {},
  };
  return {
    connect: async () => wrapper as unknown as PoolClient,
    query: (text: string, params?: unknown[]) => c.query(text, params),
  } as CreateOrderDeps["pool"];
}

async function seedRate(c: PoolClient): Promise<void> {
  await c.query(
    `INSERT INTO exchange_rates (base_currency, quote_currency, rate, note)
     VALUES ('USD', 'BOB', 6.96, 'expire-test')`,
  );
}

/** AC-MR-22: habilita el riel USD (BD de test nace con is_enabled=false). */
async function seedRails(c: PoolClient): Promise<void> {
  await c.query(`UPDATE payment_methods SET is_enabled = false`);
  await c.query(`UPDATE payment_methods SET is_enabled = true WHERE code = 'binance_pay'`);
}

async function seedManualVariant(c: PoolClient): Promise<string> {
  const slug = `exp-${randomUUID().slice(0, 8)}`;
  const p = await c.query<{ id: string }>(
    `INSERT INTO products (title, slug, status) VALUES ($1,$2,'active') RETURNING id`,
    [`T-${slug}`, slug],
  );
  const v = await c.query<{ id: string }>(
    `INSERT INTO product_variants (
       product_id, name, fulfillment_type, price_mode, list_price, is_enabled,
       price_client_usd_mode, price_client_usd_amount,
       price_reseller_usd_mode, price_reseller_usd_amount, price_base_usd) VALUES ($1,'v','manual_chat','fixed',10,true,'manual',10,'manual',10, 10)
     RETURNING id`,
    [p.rows[0].id],
  );
  return v.rows[0].id;
}

test("expire: pending→expired + release; paid = no-op", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  await withTestTransaction(await testPool(), async (c) => {
    await seedRate(c);
    await seedRails(c);
    const variantId = await seedManualVariant(c);
    const created = await createOrder(
      {
        lines: [{ variantId, quantity: 1 }],
        currency: "USD",
        methodCode: "binance_pay",
        guestEmail: "exp@test.local",
        idempotencyKey: `exp-${randomUUID()}`,
        session: null,
        correlationId: randomUUID(),
      },
      {
        pool: savepointPool(c),
        startPayment: { async start() { return { ok: true, providerRef: null }; } },
        captcha: { async verify() {} },
        currencyRail: { load: loadOrderCurrencyRail },
      },
    );

    const first = await expireOrder(c, created.orderId);
    assert.equal(first.expired, true);

    const status = await c.query<{ status: string }>(
      `SELECT status FROM orders WHERE id = $1`,
      [created.orderId],
    );
    assert.equal(status.rows[0].status, "expired");

    const second = await expireOrder(c, created.orderId);
    assert.equal(second.expired, false);
    if (!second.expired) assert.equal(second.reason, "not_pending");

    // carrera vs paid
    const paidOrder = await createOrder(
      {
        lines: [{ variantId, quantity: 1 }],
        currency: "USD",
        methodCode: "binance_pay",
        guestEmail: "paid@test.local",
        idempotencyKey: `paid-${randomUUID()}`,
        session: null,
        correlationId: randomUUID(),
      },
      {
        pool: savepointPool(c),
        startPayment: { async start() { return { ok: true, providerRef: null }; } },
        captcha: { async verify() {} },
        currencyRail: { load: loadOrderCurrencyRail },
      },
    );
    await c.query(`UPDATE orders SET status = 'paid', paid_at = now() WHERE id = $1`, [
      paidOrder.orderId,
    ]);
    const vsPaid = await expireOrder(c, paidOrder.orderId);
    assert.equal(vsPaid.expired, false);
    const stillPaid = await c.query<{ status: string }>(
      `SELECT status FROM orders WHERE id = $1`,
      [paidOrder.orderId],
    );
    assert.equal(stillPaid.rows[0].status, "paid");
  });
});

test("sweep ≤20 SKIP LOCKED marca done", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  await withTestTransaction(await testPool(), async (c) => {
    // Aislar: jobs pending ajenos (commiteados) son visibles y roban el LIMIT del sweep.
    // Al rollback de la TX de test, estos UPDATEs se revierten.
    await c.query(
      `UPDATE jobs
       SET run_at = now() + interval '1 day'
       WHERE queue = 'checkout'
         AND type = 'order.expire'
         AND status IN ('pending', 'processing')`,
    );

    await seedRate(c);
    await seedRails(c);
    const variantId = await seedManualVariant(c);
    const created = await createOrder(
      {
        lines: [{ variantId, quantity: 1 }],
        currency: "USD",
        methodCode: "binance_pay",
        guestEmail: "sw@test.local",
        idempotencyKey: `sw-${randomUUID()}`,
        session: null,
        correlationId: randomUUID(),
      },
      {
        pool: savepointPool(c),
        startPayment: { async start() { return { ok: true, providerRef: null }; } },
        captcha: { async verify() {} },
        currencyRail: { load: loadOrderCurrencyRail },
      },
    );
    const dedup = `order.expire:${created.orderId}`;
    await c.query(
      `UPDATE jobs SET run_at = now() - interval '1 minute' WHERE dedup_key = $1`,
      [dedup],
    );

    const out = await sweepExpireJobs({
      db: savepointPool(c),
      workerId: `w-${randomUUID().slice(0, 8)}`,
      limit: 20,
    });
    assert.ok(out.claimed >= 1);
    assert.ok(out.expired >= 1);
    const job = await c.query<{ status: string }>(
      `SELECT status FROM jobs WHERE dedup_key = $1`,
      [dedup],
    );
    assert.equal(job.rows[0].status, "done");
  });
});
