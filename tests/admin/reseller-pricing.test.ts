/**
 * T7 — verificación de audiencia/precio (AC-RES-01..04). No reimplementa el resolver
 * ni `createOrder` (dueños: specs/catalogo y specs/checkout): los ejercita.
 * Nivel 3: PG real, cada test en una TX con ROLLBACK.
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
import { createOrder, type CreateOrderDeps } from "../../src/features/checkout/lib/create-order.ts";
import { loadOrderCurrencyRail } from "../../src/features/checkout/lib/order-currency-rail.ts";
import { audienceFor as orderAudienceFor, buyerTypeOf } from "../../src/features/checkout/lib/create-order-party.ts";
import type { StartPaymentPort } from "../../src/features/checkout/lib/ports.ts";
import { resolveUnitPrice } from "../../src/features/product-detail/lib/price-resolver.ts";
import type { SessionDTO } from "../../src/lib/session/types.ts";

const available = isHappyPathAvailable();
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

const okStartPayment: StartPaymentPort = {
  async start(cmd) {
    return { ok: true, providerRef: `ref-${cmd.orderId.slice(0, 8)}` };
  },
};

function savepointPool(c: PoolClient): CreateOrderDeps["pool"] {
  const wrapper = {
    query: (text: string, params?: unknown[]) => {
      if (text === "BEGIN") return c.query("SAVEPOINT reseller_pricing");
      if (text === "COMMIT") return c.query("RELEASE SAVEPOINT reseller_pricing");
      if (text === "ROLLBACK") return c.query("ROLLBACK TO SAVEPOINT reseller_pricing");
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
     VALUES ('USD', 'BOB', '6.960000'::numeric, 'reseller-test')`,
  );
}

/** AC-MR-22: habilita el riel USD (BD de test nace con is_enabled=false). */
async function seedRails(c: PoolClient): Promise<void> {
  await c.query(`UPDATE payment_methods SET is_enabled = false`);
  await c.query(`UPDATE payment_methods SET is_enabled = true WHERE code = 'binance_pay'`);
}

async function setDiscountPct(c: PoolClient, pct: string): Promise<void> {
  await c.query(`UPDATE store_settings SET reseller_discount_pct = $1::numeric WHERE id = true`, [pct]);
}

async function seedAdminUser(c: PoolClient): Promise<string> {
  const id = randomUUID();
  await c.query(`INSERT INTO users (id, email, password_hash, role) VALUES ($1, $2, 'x', 'admin')`, [
    id,
    `admin-${id}@test.local`,
  ]);
  return id;
}

async function seedUser(c: PoolClient, role: "customer" | "reseller", authorizedBy?: string): Promise<string> {
  const id = randomUUID();
  await c.query(
    `INSERT INTO users (id, email, password_hash, role, reseller_authorized_by, reseller_authorized_at)
     VALUES ($1, $2, 'x', $3, $4::uuid, CASE WHEN $4::uuid IS NULL THEN NULL ELSE now() END)`,
    [id, `res-${id}@test.local`, role, authorizedBy ?? null],
  );
  return id;
}

/** Slots manuales distintos por audiencia: el resolver debe devolver el que corresponde al rol. */
async function seedVariant(c: PoolClient): Promise<string> {
  const slug = `res-${randomUUID().slice(0, 8)}`;
  const product = await c.query<{ id: string }>(
    `INSERT INTO products (title, slug, status, description) VALUES ($1, $2, 'active', 't') RETURNING id`,
    [`P-${slug}`, slug],
  );
  const variant = await c.query<{ id: string }>(
    `INSERT INTO product_variants (
       product_id, name, fulfillment_type, price_mode, list_price, is_enabled,
       price_client_usd_mode, price_client_usd_amount,
       price_reseller_usd_mode, price_reseller_usd_amount
     ) VALUES ($1, 'v1', 'own_stock', 'fixed', '100.00', true,
               'manual', '100.00', 'manual', '90.00')
     RETURNING id`,
    [product.rows[0].id],
  );
  const variantId = variant.rows[0].id;
  const payload = Buffer.from(`u-${randomUUID()}`);
  await c.query(
    `INSERT INTO stock_units (variant_id, payload_enc, content_hash, status) VALUES ($1, $2, $3, 'available')`,
    [variantId, payload, createHash("sha256").update(payload).digest()],
  );
  return variantId;
}

async function readOrder(c: PoolClient, orderId: string) {
  const order = await c.query<{ priceAudience: string; total: string; buyerType: string }>(
    `SELECT price_audience AS "priceAudience", total::text AS total, buyer_type AS "buyerType"
       FROM orders WHERE id = $1`,
    [orderId],
  );
  const item = await c.query<{ list: string; unit: string; pct: string }>(
    `SELECT list_price::text AS list, unit_price::text AS unit, reseller_discount_pct::text AS pct
       FROM order_items WHERE order_id = $1`,
    [orderId],
  );
  const head = order.rows[0];
  const line = item.rows[0];
  assert.ok(head && line, "la orden y su línea tienen que existir");
  return { head, line };
}

test("audiencia: solo sesión reseller abre el slot reseller (AC-RES-01/03)", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const variantId = await seedVariant(c);
    const customer: SessionDTO = { userId: await seedUser(c, "customer"), role: "customer" };
    const reseller: SessionDTO = { userId: await seedUser(c, "reseller", await seedAdminUser(c)), role: "reseller" };

    assert.equal(orderAudienceFor(null), "client");
    assert.equal(orderAudienceFor(customer), "client");
    assert.equal(orderAudienceFor({ userId: "u-admin", role: "admin" }), "client");
    assert.equal(orderAudienceFor(reseller), "reseller");
    assert.equal(buyerTypeOf(null), "guest");
    assert.equal(buyerTypeOf(customer), "customer");
    assert.equal(buyerTypeOf(reseller), "reseller");

    const guest = await resolveUnitPrice({ variantId, session: null, currency: "USD", pool: c });
    const asCustomer = await resolveUnitPrice({ variantId, session: customer, currency: "USD", pool: c });
    const asReseller = await resolveUnitPrice({ variantId, session: reseller, currency: "USD", pool: c });
    assert.equal(guest.roleAudience, "client");
    assert.equal(guest.amount, "100.00");
    assert.deepEqual(asCustomer, guest, "customer usa el mismo slot que guest");
    assert.equal(asReseller.roleAudience, "reseller");
    assert.equal(asReseller.amount, "90.00", "reseller usa price_reseller_usd");
  });
});

test("create USD de invitado: audiencia client, sin descuento y totales del servidor (AC-RES-01/02)", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    await seedRate(c);
    await seedRails(c);
    await setDiscountPct(c, "15.00");
    const variantId = await seedVariant(c);

    // El cliente intenta imponer audiencia y totales: createOrder debe ignorarlos.
    const forged = {
      lines: [{ variantId, quantity: 1 }],
      currency: "USD",
      methodCode: "binance_pay",
      guestEmail: "guest@test.local",
      idempotencyKey: `guest-${randomUUID()}`,
      session: null,
      correlationId: randomUUID(),
      clientQuotedTotal: "1.00",
      clientQuotedPrices: [{ variantId, unitPrice: "1.00" }],
      audience: "reseller",
      priceAudience: "reseller",
    };

    const result = await createOrder(forged, {
      pool: savepointPool(c),
      startPayment: okStartPayment,
      captcha: { async verify() {} },
      currencyRail: { load: loadOrderCurrencyRail },
    });

    assert.equal(result.priceAudience, "client");
    const { head, line } = await readOrder(c, result.orderId);
    assert.equal(head.priceAudience, "client");
    assert.equal(head.buyerType, "guest");
    assert.equal(head.total, "100.00");
    assert.equal(line.list, "100.00");
    assert.equal(line.unit, "100.00");
    assert.equal(line.pct, "0.00");
  });
});

test("create USD de revendedor: slot + pct + snapshot del descuento (AC-RES-02/03)", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    await seedRate(c);
    await seedRails(c);
    await setDiscountPct(c, "15.00");
    const variantId = await seedVariant(c);
    // Un revendedor real queda autorizado por un admin (`ck_reseller_authorized`).
    const adminId = await seedAdminUser(c);
    const resellerId = await seedUser(c, "reseller", adminId);

    const result = await createOrder(
      {
        lines: [{ variantId, quantity: 1 }],
        currency: "USD",
        methodCode: "binance_pay",
        idempotencyKey: `reseller-${randomUUID()}`,
        session: { userId: resellerId, role: "reseller" },
        correlationId: randomUUID(),
      },
      { pool: savepointPool(c), startPayment: okStartPayment, captcha: { async verify() {} }, currencyRail: { load: loadOrderCurrencyRail } },
    );

    assert.equal(result.priceAudience, "reseller");
    const { head, line } = await readOrder(c, result.orderId);
    assert.equal(head.priceAudience, "reseller");
    assert.equal(head.buyerType, "reseller");
    // Base de la audiencia = slot reseller 90.00; 15% ⇒ 76.50, y el snapshot conserva la base.
    assert.equal(line.list, "90.00");
    assert.equal(line.unit, "76.50");
    assert.equal(line.pct, "15.00");
    assert.equal(head.total, "76.50");
  });
});

test("descuento 0: el snapshot guarda 0.00 y el unitario es el del slot", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    await seedRate(c);
    await seedRails(c);
    await setDiscountPct(c, "0");
    const variantId = await seedVariant(c);
    const adminId = await seedAdminUser(c);
    const resellerId = await seedUser(c, "reseller", adminId);

    const result = await createOrder(
      {
        lines: [{ variantId, quantity: 1 }],
        currency: "USD",
        methodCode: "binance_pay",
        idempotencyKey: `zero-${randomUUID()}`,
        session: { userId: resellerId, role: "reseller" },
        correlationId: randomUUID(),
      },
      { pool: savepointPool(c), startPayment: okStartPayment, captcha: { async verify() {} }, currencyRail: { load: loadOrderCurrencyRail } },
    );

    const { line } = await readOrder(c, result.orderId);
    assert.equal(line.unit, "90.00");
    assert.equal(line.pct, "0.00");
  });
});
