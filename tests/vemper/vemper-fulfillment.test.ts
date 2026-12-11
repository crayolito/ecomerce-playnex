/**
 * U5 — fulfillment Vemper: `POST /orders` idempotente por `order_id` y sondeo
 * `GET /orders/:id` → entrega cifrada. Contra `playnex_vemper_test` (BD real,
 * gated sin DATABASE_URL_TEST) con HTTP simulado; semántica según
 * `docs/proveedores/vemper-api.md` §5/§6.
 */
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { after, test } from "node:test";
import type { Pool, PoolClient } from "pg";
import {
  ensureSchemaOnce,
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
  withTestTransaction,
} from "../../scripts/pg-test-harness.mjs";

const KEYRING = Buffer.concat([Buffer.from([1]), Buffer.from([1]), randomBytes(32)]).toString("base64");
process.env.PLAYNEX_DATA_KEYRING = KEYRING;

const { createProviderOrder } = await import(
  "../../src/features/vemper/application/create-provider-order.ts"
);
const { reconcileProviderOrder } = await import(
  "../../src/features/vemper/application/reconcile-provider-order.ts"
);
const { retryPendingOrders } = await import(
  "../../src/features/vemper/application/retry-pending-orders.ts"
);
import type { ProviderCall } from "../../src/features/vemper/domain/error-classification.ts";
import { getIntentById } from "../../src/features/vemper/data/provider-orders.ts";
import { vemperWork, type VemperWorkMethods } from "../../src/features/vemper/ports/work-client";

const hasDb = isHappyPathAvailable();
let sharedPool: Pool | null = null;

async function pool(): Promise<Pool> {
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

const PROVIDER = "vemper";
const ok = (body: unknown, status = 201): ProviderCall<unknown> => ({ ok: true, status, body });
const failure = (
  kind: "business" | "rate_limited" | "transient" | "timeout" | "config",
  status: number | null = 500,
): ProviderCall<unknown> => ({ ok: false, kind, status, detail: null, retryAfterMs: null });

type FakeVemper = VemperWorkMethods & {
  creates: { orderId: string; priceId: string; quantity: number; fields?: Record<string, unknown> }[];
  gets: string[];
};

function fakeVemper(input: {
  create?:
    | ProviderCall<unknown>
    | ((req: { orderId: string; products: { priceId: string; quantity: number; additionalFields?: Record<string, string> }[] }) => ProviderCall<unknown>);
  get?: ProviderCall<unknown> | ((id: string) => ProviderCall<unknown>);
}): FakeVemper {
  const creates: FakeVemper["creates"] = [];
  const gets: string[] = [];
  return {
    creates,
    gets,
    createOrder: async (req) => {
      creates.push({
        orderId: req.orderId,
        priceId: req.products[0]?.priceId ?? "",
        quantity: req.products[0]?.quantity ?? 0,
        fields: req.products[0]?.additionalFields,
      });
      const scripted = typeof input.create === "function" ? input.create(req) : input.create;
      return scripted ?? ok({ id: "vorder-1", external_order_id: req.orderId, status: "pending" });
    },
    getOrder: async (id) => {
      gets.push(id);
      const scripted = typeof input.get === "function" ? input.get(id) : input.get;
      return scripted ?? ok({ id, status: "pending" }, 200);
    },
  };
}

type Fixture = { providerOrderId: string; orderItemId: string };

/** Cuenta del proveedor habilitada con saldo (los creates exigen saldo conocido). */
async function seedVemperAccount(c: PoolClient): Promise<void> {
  await c.query(`DELETE FROM provider_accounts WHERE provider = $1`, [PROVIDER]);
  await c.query(
    `INSERT INTO provider_accounts
       (provider, display_name, enabled, cost_currency, balance_amount,
        low_balance_threshold, sync_interval_minutes, stale_after_intervals, has_webhooks)
     VALUES ($1, 'Vemper', true, 'USD', '100', null, 15, 3, false)`,
    [PROVIDER],
  );
}

async function seedVemperOrder(
  c: PoolClient,
  opts: {
    status?: "pending" | "processing" | "unknown";
    externalId?: string | null;
    quantity?: number;
    inputData?: Record<string, unknown>;
  } = {},
): Promise<Fixture> {
  await seedVemperAccount(c);
  const productId = randomUUID();
  await c.query(`INSERT INTO products (id, title, slug, status) VALUES ($1, 'P', $2, 'active')`, [
    productId,
    `p-${productId}`,
  ]);
  const providerVariantId = randomUUID();
  await c.query(
    `INSERT INTO provider_variants (id, provider, external_price_id, cost, is_active)
     VALUES ($1, $2, $3, 0.1, true)`,
    [providerVariantId, PROVIDER, "price-uuid-1"],
  );
  const variantId = randomUUID();
  await c.query(
    `INSERT INTO product_variants
       (id, product_id, name, fulfillment_type, provider_variant_id, price_mode, list_price, is_enabled)
     VALUES ($1, $2, 'v', 'provider_code', $3, 'fixed', 10, true)`,
    [variantId, productId, providerVariantId],
  );
  const orderId = randomUUID();
  await c.query(
    `INSERT INTO orders
       (id, buyer_type, guest_email, status, price_audience, fx_rate_to_bob, subtotal, total, paid_at)
     VALUES ($1, 'guest', $2, 'paid', 'client', 1, 10, 10, now())`,
    [orderId, `g-${orderId}@test.local`],
  );
  const orderItemId = randomUUID();
  const quantity = opts.quantity ?? 1;
  const inputData = JSON.stringify(opts.inputData ?? {});
  // line_total = unit_price * quantity (CHECK ck_item_line_total).
  await c.query(
    `INSERT INTO order_items
       (id, order_id, variant_id, product_title, variant_name, fulfillment_type,
        quantity, input_data, list_price, unit_price, line_total, fulfillment_status)
     VALUES ($1, $2, $3, 'Producto', 'Variante', 'provider_code', $4, $5::jsonb, 10, 10, 10 * $4, 'pending')`,
    [orderItemId, orderId, variantId, quantity, inputData],
  );
  const providerOrderId = randomUUID();
  await c.query(
    `INSERT INTO provider_orders
       (id, order_item_id, provider, status, idempotency_key, external_order_id, retry_count, next_retry_at)
     VALUES ($1, $2, $3, $4, $5, $6, 0, now() - interval '1 minute')`,
    [
      providerOrderId,
      orderItemId,
      PROVIDER,
      opts.status ?? "pending",
      `${orderItemId}-1`,
      opts.externalId === undefined ? null : opts.externalId,
    ],
  );
  return { providerOrderId, orderItemId };
}

async function runCreate(
  c: PoolClient,
  seed: Fixture,
  client: FakeVemper,
) {
  return createProviderOrder(
    { db: c, client: vemperWork(client), provider: PROVIDER, correlationId: "test-u5-create", now: () => Date.now() },
    { orderItemId: seed.orderItemId },
  );
}

async function runReconcile(c: PoolClient, seed: Fixture, client: FakeVemper) {
  const intent = await getIntentById(c, seed.providerOrderId);
  assert.ok(intent);
  return reconcileProviderOrder(
    { db: c, client: vemperWork(client), provider: PROVIDER, correlationId: "test-u5-reconcile", now: () => Date.now() },
    { intent },
  );
}

test("U5: crea orden con price_id del espejo, quantity e input_data (§5)", { skip: !hasDb }, async () => {
  await withTestTransaction(await pool(), async (c) => {
    const seed = await seedVemperOrder(c, {
      quantity: 2,
      inputData: { player_id: "123456789", server_id: "1234" },
    });
    const fake = fakeVemper({});
    const result = await runCreate(c, seed, fake);

    assert.equal(result.outcome, "unknown");
    assert.equal(result.reason, "order_pending");
    assert.equal(fake.creates.length, 1);
    assert.equal(fake.creates[0].orderId, `${seed.orderItemId}-1`);
    assert.equal(fake.creates[0].priceId, "price-uuid-1");
    assert.equal(fake.creates[0].quantity, 2);
    assert.deepEqual(fake.creates[0].fields, { player_id: "123456789", server_id: "1234" });

    const intent = await getIntentById(c, seed.providerOrderId);
    assert.equal(intent?.status, "unknown");
    assert.equal(intent?.externalOrderId, "vorder-1");
  });
});

test("U5: business (400) es terminal con auditoría; el comprador no pierde", { skip: !hasDb }, async () => {
  await withTestTransaction(await pool(), async (c) => {
    const seed = await seedVemperOrder(c);
    const fake = fakeVemper({ create: () => failure("business", 400) });
    const result = await runCreate(c, seed, fake);

    assert.equal(result.outcome, "failed");
    const intent = await getIntentById(c, seed.providerOrderId);
    assert.equal(intent?.status, "failed");
    const audit = await c.query<{ action: string }>(
      `SELECT action FROM audit_log WHERE entity_id = $1 AND action = 'provider.fulfillment.failed'`,
      [seed.providerOrderId],
    );
    assert.equal(audit.rows.length, 1);
  });
});

test("U5: transitorio (timeout) va a unknown con next_retry_at y NO consume intento de negocio", { skip: !hasDb }, async () => {
  await withTestTransaction(await pool(), async (c) => {
    const seed = await seedVemperOrder(c);
    const fake = fakeVemper({ create: () => failure("timeout") });
    const result = await runCreate(c, seed, fake);

    assert.equal(result.outcome, "unknown");
    const row = await c.query<{ status: string; attempt_no: number; next_retry_at: string | null }>(
      `SELECT status, attempt_no, next_retry_at FROM provider_orders WHERE id = $1`,
      [seed.providerOrderId],
    );
    assert.equal(row.rows[0].status, "unknown");
    assert.equal(row.rows[0].attempt_no, 1);
    assert.ok(row.rows[0].next_retry_at !== null);
  });
});

test("U5: completed en línea con gift cards entrega cifrada", { skip: !hasDb }, async () => {
  await withTestTransaction(await pool(), async (c) => {
    const seed = await seedVemperOrder(c);
    const card = { code: "CODE-123", pin: "9999", serial_number: "S-1", value: "2", currency: "USD" };
    const fake = fakeVemper({
      create: () => ok({ id: "vorder-1", status: "completed", gift_cards: [card] }),
    });
    const result = await runCreate(c, seed, fake);

    assert.equal(result.outcome, "created");
    const intent = await getIntentById(c, seed.providerOrderId);
    assert.equal(intent?.status, "completed");
    const delivery = await c.query<{ content_enc: string }>(
      `SELECT content_enc FROM deliveries WHERE order_item_id = $1`,
      [seed.orderItemId],
    );
    assert.equal(delivery.rows.length, 1);
    // El contenido está cifrado: NUNCA viaja en claro en la BD.
    assert.equal(delivery.rows[0].content_enc.includes("CODE-123"), false);
    const item = await c.query<{ fulfillment_status: string }>(
      `SELECT fulfillment_status FROM order_items WHERE id = $1`,
      [seed.orderItemId],
    );
    assert.equal(item.rows[0].fulfillment_status, "delivered");
  });
});

test("U5: sondeo completed entrega una sola vez; el segundo sondeo es skipped", { skip: !hasDb }, async () => {
  await withTestTransaction(await pool(), async (c) => {
    const seed = await seedVemperOrder(c, { status: "unknown", externalId: "vorder-1" });
    const card = { code: "CODE-XYZ", pin: null, serial_number: null, value: "1.9", currency: "USD" };
    const fake = fakeVemper({ get: () => ok({ id: "vorder-1", status: "completed", gift_cards: [card] }, 200) });

    const first = await runReconcile(c, seed, fake);
    assert.equal(first.outcome, "delivered");

    const second = await runReconcile(c, seed, fake);
    assert.equal(second.outcome, "skipped");
    const deliveries = await c.query<{ id: string }>(
      `SELECT id FROM deliveries WHERE order_item_id = $1`,
      [seed.orderItemId],
    );
    assert.equal(deliveries.rows.length, 1);
  });
});

test("U5: sondeo failed → intent failed; el saldo lo devuelve el proveedor (§6)", { skip: !hasDb }, async () => {
  await withTestTransaction(await pool(), async (c) => {
    const seed = await seedVemperOrder(c, { status: "unknown", externalId: "vorder-9" });
    const fake = fakeVemper({ get: () => ok({ id: "vorder-9", status: "failed", error_message: "sin stock" }, 200) });
    const result = await runReconcile(c, seed, fake);
    assert.equal(result.outcome, "failed");
    assert.equal(result.reason, "provider_failed");
    const intent = await getIntentById(c, seed.providerOrderId);
    assert.equal(intent?.status, "failed");
  });
});

test("U5: el tick drena un unknown de Vemper hasta entregar (sin webhook)", { skip: !hasDb }, async () => {
  await withTestTransaction(await pool(), async (c) => {
    const seed = await seedVemperOrder(c, { status: "unknown", externalId: "vorder-2" });
    const card = { code: "CODE-TICK", pin: "77", serial_number: null, value: "1.9", currency: "USD" };
    const fake = fakeVemper({ get: () => ok({ id: "vorder-2", status: "completed", gift_cards: [card] }, 200) });
    const result = await retryPendingOrders({
      db: c,
      client: vemperWork(fake),
      provider: PROVIDER,
      correlationId: "test-u5-tick",
      now: () => Date.now(),
      limit: 10,
    });
    assert.ok(result.claimed >= 1);
    assert.equal(result.reconciled, 1);
    const item = await c.query<{ fulfillment_status: string }>(
      `SELECT fulfillment_status FROM order_items WHERE id = $1`,
      [seed.orderItemId],
    );
    assert.equal(item.rows[0].fulfillment_status, "delivered");
    // Sondeó con el id externo guardado (NV-1: el create devolvió ese valor).
    assert.deepEqual(fake.gets, ["vorder-2"]);
  });
});
