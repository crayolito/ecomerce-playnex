/**
 * S3 — detalle del ítem del proveedor y pedidos vinculados:
 *  - authz admin en servidor (401/403) y validación de input antes de consultar;
 *  - alcance por proveedor + ítem (sin cruzar proveedores) y sin fuga de PII;
 *  - mapeo del DTO, tope de pedidos y orden más reciente primero;
 *  - caso sin vínculo local: no inventa pedidos;
 *  - integración opcional contra la BD real (gated sin DATABASE_URL_TEST).
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import type { Pool, PoolClient } from "pg";
import {
  ensureSchemaOnce,
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
} from "../../scripts/pg-test-harness.mjs";
import { getProviderVariantDetail } from "../../src/features/vemper/application/provider-variant-detail.ts";
import {
  loadProviderVariantDetail,
  loadProviderVariantOrders,
  PROVIDER_VARIANT_ORDER_LIMIT,
} from "../../src/features/vemper/data/provider-variant-detail.ts";
import type { AdminDeps } from "../../src/features/admin/data/admin-mutation.ts";
import type { SessionDTO } from "../../src/lib/session/types.ts";

type QueryCall = { sql: string; params: unknown[] };
type FakeQueryable = { query: PoolClient["query"] };

function fakeDb(handler: (sql: string, params: unknown[]) => unknown[]): {
  db: FakeQueryable;
  calls: QueryCall[];
} {
  const calls: QueryCall[] = [];
  const query = async (sql: string, params: unknown[] = []) => {
    calls.push({ sql, params });
    return { rows: handler(sql, params), rowCount: 0 };
  };
  return { db: { query: query as unknown as PoolClient["query"] }, calls };
}

function fakeDeps(session: SessionDTO | null, db: FakeQueryable): AdminDeps {
  return {
    getSession: async () => session,
    getIp: async () => "127.0.0.1",
    pool: {
      query: db.query as unknown as Pool["query"],
      connect: async () => {
        throw new Error("lectura admin no debe abrir transacción");
      },
    },
    invalidate: () => undefined,
    securitySink: () => undefined,
  };
}

const ADMIN_SESSION: SessionDTO = { userId: randomUUID(), role: "admin" };
const CUSTOMER_SESSION: SessionDTO = { userId: randomUUID(), role: "customer" };

const PROVIDER = "hexz";
const VARIANT_ID = "0190a000-0000-7000-8000-000000000001";

function detailRow(overrides: Record<string, unknown> = {}) {
  return {
    id: VARIANT_ID,
    provider: PROVIDER,
    external_price_id: "price_1",
    external_product_id: "product_1",
    external_title: "Plan Uno",
    external_name: "plan uno",
    cost: "5.0000",
    cost_source_amount: "5.0000",
    cost_source_currency: "USD",
    stock: 7,
    is_active: true,
    missing_since: null,
    category_external_ids: ["cat_1"],
    categories: [{ externalId: "cat_1", name: "Juegos" }],
    validation_status: "invalid",
    validation_reasons: [{ code: "COST_MISSING", field: "cost" }],
    validated_at: "2026-12-31T10:00:00+00:00",
    ...overrides,
  };
}

function linkedRow() {
  return {
    product_id: randomUUID(),
    product_title: "Producto Local",
    variant_id: randomUUID(),
    variant_name: "Variante A",
    fulfillment_type: "provider_code",
    is_enabled: true,
  };
}

function orderRow(index: number) {
  return {
    order_id: randomUUID(),
    public_code: `PX-00000${index}`,
    status: "completed",
    created_at: `2026-12-3${index}T10:00:00+00:00`,
    quantity: index + 1,
    product_title: "Producto Local",
    variant_name: "Variante A",
  };
}

test("S3: sin sesión ⇒ UNAUTHENTICATED y no toca la BD", async () => {
  const { db, calls } = fakeDb(() => []);
  const result = await getProviderVariantDetail(fakeDeps(null, db), {
    provider: PROVIDER,
    providerVariantId: VARIANT_ID,
  });
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.error.code, "UNAUTHENTICATED");
  assert.equal(calls.length, 0);
});

test("S3: customer ⇒ FORBIDDEN y no toca la BD", async () => {
  const { db, calls } = fakeDb(() => []);
  const result = await getProviderVariantDetail(fakeDeps(CUSTOMER_SESSION, db), {
    provider: PROVIDER,
    providerVariantId: VARIANT_ID,
  });
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.error.code, "FORBIDDEN");
  assert.equal(calls.length, 0);
});

test("S3: input inválido o campo extra ⇒ VALIDATION_FAILED sin consultar", async () => {
  for (const raw of [
    { provider: "MAL!", providerVariantId: VARIANT_ID },
    { provider: PROVIDER, providerVariantId: "no-uuid" },
    { provider: PROVIDER, providerVariantId: VARIANT_ID, extra: "x" },
    null,
  ]) {
    const { db, calls } = fakeDb(() => []);
    const result = await getProviderVariantDetail(fakeDeps(ADMIN_SESSION, db), raw);
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.error.code, "VALIDATION_FAILED");
    assert.equal(calls.length, 0);
  }
});

test("S3: mapea ítem, vínculos y pedidos con alcance por proveedor y sin PII", async () => {
  const linked = linkedRow();
  const orders = [orderRow(2), orderRow(1)];
  const { db, calls } = fakeDb((sql) => {
    if (sql.includes("order_items")) return orders;
    if (sql.includes("JOIN products p")) return [linked];
    return [detailRow()];
  });

  const result = await getProviderVariantDetail(fakeDeps(ADMIN_SESSION, db), {
    provider: PROVIDER,
    providerVariantId: VARIANT_ID,
  });
  assert.equal(result.ok, true);
  if (!result.ok) return;

  assert.deepEqual(result.data.item, {
    id: VARIANT_ID,
    provider: PROVIDER,
    externalPriceId: "price_1",
    externalProductId: "product_1",
    externalTitle: "Plan Uno",
    externalName: "plan uno",
    cost: "5.0000",
    costSourceAmount: "5.0000",
    costSourceCurrency: "USD",
    stock: 7,
    isActive: true,
    missingSince: null,
    categoryExternalIds: ["cat_1"],
    categories: [{ externalId: "cat_1", name: "Juegos" }],
    validationStatus: "invalid",
    validationReasons: [{ code: "COST_MISSING", field: "cost" }],
    validatedAt: "2026-12-31T10:00:00+00:00",
  });
  assert.equal(result.data.linkedProducts.length, 1);
  assert.equal(result.data.linkedProducts[0].productTitle, "Producto Local");
  assert.equal(result.data.linkedProducts[0].fulfillmentType, "provider_code");
  assert.deepEqual(
    result.data.orders.map((order) => ({
      publicCode: order.publicCode,
      status: order.status,
      quantity: order.quantity,
      createdAt: order.createdAt,
    })),
    [
      { publicCode: "PX-000002", status: "completed", quantity: 3, createdAt: "2026-12-32T10:00:00+00:00" },
      { publicCode: "PX-000001", status: "completed", quantity: 2, createdAt: "2026-12-31T10:00:00+00:00" },
    ],
  );
  assert.equal(result.data.hasMoreOrders, false);

  assert.equal(calls.length, 3, "detalle = 3 queries fijas, sin N+1");
  for (const call of calls) {
    assert.equal(call.params[0], PROVIDER, "toda consulta acota por proveedor");
    assert.equal(call.params[1], VARIANT_ID, "toda consulta acota por ítem");
    assert.doesNotMatch(call.sql, /guest_email|guest_phone|user_id|password/i);
  }
  const ordersSql = calls.find((call) => call.sql.includes("order_items"))?.sql ?? "";
  assert.match(ordersSql, /ORDER BY o\.created_at DESC, o\.id DESC/);
  assert.equal(calls.find((call) => call.sql.includes("order_items"))?.params[2], PROVIDER_VARIANT_ORDER_LIMIT + 1);
});

test("S3: ítem inexistente o de otro proveedor ⇒ null y no consulta vínculos ni pedidos", async () => {
  const { db, calls } = fakeDb(() => []);
  const detail = await loadProviderVariantDetail(db, PROVIDER, VARIANT_ID);
  assert.equal(detail, null);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].params[0], PROVIDER);
  assert.equal(calls[0].params[1], VARIANT_ID);

  const { db: emptyDb } = fakeDb((sql) => {
    if (sql.includes("order_items")) return [];
    if (sql.includes("JOIN products p")) return [];
    return [detailRow()];
  });
  const noLinks = await loadProviderVariantDetail(emptyDb, PROVIDER, VARIANT_ID);
  assert.ok(noLinks);
  assert.deepEqual(noLinks.linkedProducts, []);
  assert.deepEqual(noLinks.orders, [], "sin vínculo local no se inventan pedidos");
  assert.equal(noLinks.hasMoreOrders, false);
});

test("S3: pedidos con tope razonable y flag hasMore", async () => {
  const rows = Array.from({ length: 51 }, (_, index) => orderRow(index));
  const { db, calls } = fakeDb(() => rows);
  const history = await loadProviderVariantOrders(db, PROVIDER, VARIANT_ID, 999);
  assert.equal(history.orders.length, 50);
  assert.equal(history.hasMore, true);
  assert.equal(calls[0].params[2], 51, "tope máximo 50 (+1 para detectar hasMore)");
});

const hasDb = isHappyPathAvailable();
let sharedPool: Pool | null = null;

async function realDb(): Promise<Pool> {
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

test("S3 (BD real): pedidos vinculados con cantidad sumada, más reciente primero, sin cruzar proveedor", { skip: !hasDb }, async () => {
  const c = await realDb();
  const provider = `pvd_${randomUUID().replace(/-/g, "").slice(0, 8)}`;
  const otherProvider = `pvo_${randomUUID().replace(/-/g, "").slice(0, 8)}`;
  const slug = `s3-${randomUUID().slice(0, 8)}`;
  try {
    for (const p of [provider, otherProvider]) {
      await c.query(
        `INSERT INTO provider_accounts (provider, display_name, enabled, cost_currency)
         VALUES ($1, $1, true, 'USD')`,
        [p],
      );
    }
    const variant = await c.query<{ id: string }>(
      `INSERT INTO provider_variants (provider, external_price_id, external_title, cost, stock, is_active, validation_status, validation_reasons)
       VALUES ($1, 'plan-s3', 'Plan S3', 5, 4, true, 'valid', '[]') RETURNING id`,
      [provider],
    );
    const otherVariant = await c.query<{ id: string }>(
      `INSERT INTO provider_variants (provider, external_price_id, external_title, cost, stock, is_active, validation_status, validation_reasons)
       VALUES ($1, 'plan-otro', 'Plan Otro', 3, 4, true, 'valid', '[]') RETURNING id`,
      [otherProvider],
    );
    const product = await c.query<{ id: string }>(
      `INSERT INTO products (title, slug, status) VALUES ($1, $2, 'hidden') RETURNING id`,
      [`S3 Producto ${slug}`, slug],
    );
    const localVariant = await c.query<{ id: string }>(
      `INSERT INTO product_variants
         (product_id, name, fulfillment_type, provider_variant_id, price_mode, list_price, is_enabled)
       VALUES ($1, 'v1', 'provider_code', $2, 'commission', 0, true) RETURNING id`,
      [product.rows[0].id, variant.rows[0].id],
    );
    const otherLocal = await c.query<{ id: string }>(
      `INSERT INTO product_variants
         (product_id, name, fulfillment_type, provider_variant_id, price_mode, list_price, is_enabled)
       VALUES ($1, 'v2', 'provider_code', $2, 'commission', 0, true) RETURNING id`,
      [product.rows[0].id, otherVariant.rows[0].id],
    );
    const makeOrder = async (marker: string, variantId: string, qty: number, createdAt: string) => {
      const order = await c.query<{ id: string }>(
        `INSERT INTO orders
           (public_code, guest_email, buyer_type, status, currency, subtotal, total, price_audience, fx_rate_to_bob, created_at)
         VALUES ($1, $2, 'guest', 'completed', 'BOB', 10, 10, 'client', 1, $3) RETURNING id`,
        [`S3-${marker}-${randomUUID().slice(0, 6)}`, `${slug}-${marker}@test.local`, createdAt],
      );
      await c.query(
        `INSERT INTO order_items
           (order_id, variant_id, product_title, variant_name, fulfillment_type, quantity, list_price, unit_price, line_total)
         VALUES ($1, $2, 'S3 Producto', 'v1', 'provider_code', $3, 10, 10, $4)`,
        [order.rows[0].id, variantId, qty, 10 * qty],
      );
      return order.rows[0].id;
    };
    const older = await makeOrder("viejo", localVariant.rows[0].id, 1, "2026-12-01T10:00:00Z");
    const newer = await makeOrder("nuevo", localVariant.rows[0].id, 2, "2026-12-02T10:00:00Z");
    await makeOrder("otro", otherLocal.rows[0].id, 5, "2026-12-03T10:00:00Z");

    const detail = await loadProviderVariantDetail(c, provider, variant.rows[0].id);
    assert.ok(detail);
    assert.equal(detail.item.externalTitle, "Plan S3");
    assert.equal(detail.linkedProducts.length, 1);
    assert.equal(detail.linkedProducts[0].productTitle, `S3 Producto ${slug}`);
    assert.deepEqual(
      detail.orders.map((order) => ({ orderId: order.orderId, quantity: order.quantity })),
      [
        { orderId: newer, quantity: 2 },
        { orderId: older, quantity: 1 },
      ],
      "más reciente primero y sólo pedidos de este proveedor/ítem",
    );

    const empty = await loadProviderVariantDetail(c, otherProvider, otherVariant.rows[0].id);
    assert.ok(empty);
    assert.equal(empty.orders.length, 1, "el ítem del otro proveedor ve su propio pedido");
  } finally {
    await c.query(
      `DELETE FROM order_items WHERE order_id IN
         (SELECT id FROM orders WHERE guest_email LIKE $1)`,
      [`${slug}-%`],
    );
    await c.query(`DELETE FROM orders WHERE guest_email LIKE $1`, [`${slug}-%`]);
    await c.query(
      `DELETE FROM product_variants WHERE provider_variant_id IN
         (SELECT id FROM provider_variants WHERE provider = ANY($1::text[]))`,
      [[provider, otherProvider]],
    );
    await c.query(`DELETE FROM products WHERE slug = $1`, [slug]);
    await c.query(`DELETE FROM provider_variants WHERE provider = ANY($1::text[])`, [[provider, otherProvider]]);
    await c.query(`DELETE FROM provider_accounts WHERE provider = ANY($1::text[])`, [[provider, otherProvider]]);
  }
});
