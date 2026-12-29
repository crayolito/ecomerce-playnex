/**
 * D-STOCK-PAID / AC-G5: sweep completo de expiración sobre pedido paid
 * con reserved_until vencido no debe liberar stock (sigue reserved).
 * No toca CHECK ni usa 'infinity'.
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
import {
  createOrder,
  type CreateOrderDeps,
} from "../../src/features/checkout/lib/create-order.ts";
import { loadOrderCurrencyRail } from "../../src/features/checkout/lib/order-currency-rail.ts";
import { sweepExpireJobs } from "../../src/features/checkout/lib/expire-order.ts";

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
      if (text === "BEGIN") return c.query("SAVEPOINT checkout_paid_sweep");
      if (text === "COMMIT")
        return c.query("RELEASE SAVEPOINT checkout_paid_sweep");
      if (text === "ROLLBACK")
        return c.query("ROLLBACK TO SAVEPOINT checkout_paid_sweep");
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
     VALUES ('USD', 'BOB', 6.96, 'paid-sweep-test')`,
  );
}

/** AC-MR-22: habilita el riel USD (BD de test nace con is_enabled=false). */
async function seedRails(c: PoolClient): Promise<void> {
  await c.query(`UPDATE payment_methods SET is_enabled = false`);
  await c.query(`UPDATE payment_methods SET is_enabled = true WHERE code = 'binance_pay'`);
}

async function seedOwnStockVariant(c: PoolClient): Promise<string> {
  const slug = `psw-${randomUUID().slice(0, 8)}`;
  const p = await c.query<{ id: string }>(
    `INSERT INTO products (title, slug, status) VALUES ($1,$2,'active') RETURNING id`,
    [`T-${slug}`, slug],
  );
  const v = await c.query<{ id: string }>(
    `INSERT INTO product_variants (
       product_id, name, fulfillment_type, price_mode, list_price, is_enabled,
       price_client_usd_mode, price_client_usd_amount,
       price_reseller_usd_mode, price_reseller_usd_amount, price_base_usd) VALUES ($1,'v','own_stock','fixed',10,true,'manual',10,'manual',10, 10)
     RETURNING id`,
    [p.rows[0].id],
  );
  const variantId = v.rows[0].id;
  const payload = Buffer.from(`u-${randomUUID()}`);
  const hash = createHash("sha256").update(payload).digest();
  await c.query(
    `INSERT INTO stock_units (variant_id, payload_enc, content_hash, status)
     VALUES ($1, $2, $3, 'available')`,
    [variantId, payload, hash],
  );
  return variantId;
}

test("sweep expire sobre paid + reserved_until vencido mantiene stock reserved", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  await withTestTransaction(await testPool(), async (c) => {
    // Aislar: jobs pending ajenos no deben robar el LIMIT del sweep.
    await c.query(
      `UPDATE jobs
       SET run_at = now() + interval '1 day'
       WHERE queue = 'checkout'
         AND type = 'order.expire'
         AND status IN ('pending', 'processing')`,
    );

    await seedRate(c);
    await seedRails(c);
    const variantId = await seedOwnStockVariant(c);
    const created = await createOrder(
      {
        lines: [{ variantId, quantity: 1 }],
        currency: "USD",
        methodCode: "binance_pay",
        guestEmail: "paid-sweep@test.local",
        idempotencyKey: `psw-${randomUUID()}`,
        session: null,
        correlationId: randomUUID(),
      },
      {
        pool: savepointPool(c),
        startPayment: {
          async start() {
            return { ok: true, providerRef: null };
          },
        },
        captcha: { async verify() {} },
        currencyRail: { load: loadOrderCurrencyRail },
      },
    );

    await c.query(
      `UPDATE orders SET status = 'paid', paid_at = now() WHERE id = $1`,
      [created.orderId],
    );

    // TTL vencido sin tocar CHECK (reserved_until NOT NULL mientras status=reserved).
    const ttl = await c.query<{ n: number }>(
      `UPDATE stock_units su
       SET reserved_until = now() - interval '1 hour',
           updated_at = now()
       FROM order_items oi
       WHERE oi.order_id = $1
         AND su.order_item_id = oi.id
         AND su.status = 'reserved'
       RETURNING 1`,
      [created.orderId],
    );
    assert.equal(ttl.rowCount ?? ttl.rows.length, 1);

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
    assert.ok(out.claimed >= 1, "sweep debe claimar el job expire del paid");
    assert.equal(out.expired, 0, "pedido paid no debe expirar");
    assert.ok(out.skipped >= 1, "expire sobre paid = skip");

    const order = await c.query<{ status: string }>(
      `SELECT status FROM orders WHERE id = $1`,
      [created.orderId],
    );
    assert.equal(order.rows[0].status, "paid");

    const stock = await c.query<{ status: string; available: number }>(
      `SELECT su.status,
              (SELECT count(*)::int FROM stock_units x
               WHERE x.id = su.id AND x.status = 'available') AS available
       FROM stock_units su
       JOIN order_items oi ON oi.id = su.order_item_id
       WHERE oi.order_id = $1`,
      [created.orderId],
    );
    assert.equal(stock.rows.length, 1);
    assert.equal(stock.rows[0].status, "reserved");
    assert.equal(stock.rows[0].available, 0);

    const job = await c.query<{ status: string }>(
      `SELECT status FROM jobs WHERE dedup_key = $1`,
      [dedup],
    );
    assert.equal(job.rows[0].status, "done");
  });
});
