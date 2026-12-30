/**
 * F4 — filtros nuevos del listado de pedidos: comprador, origen, proveedor y
 * producto/variante (EXISTS sobre order_items → product_variants → provider_variants).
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
import { listOrders } from "../../src/features/admin/application/list-orders.ts";
import type { AdminDeps } from "../../src/features/admin/data/admin-mutation.ts";
import type { SessionDTO } from "../../src/lib/session/types.ts";

function at(offsetMinutes: number): string {
  return new Date(Date.now() + offsetMinutes * 60_000).toISOString();
}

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

type TestDeps = AdminDeps & { enterRequestScope: () => Promise<void> };

function depsFor(client: PoolClient, session: SessionDTO | null): TestDeps {
  return {
    getSession: async () => session,
    getIp: async () => "203.0.113.7",
    pool: { query: (text: string, params?: unknown[]) => client.query(text, params) } as AdminDeps["pool"],
    invalidate: () => {},
    securitySink: () => {},
    enterRequestScope: async () => {},
  };
}

async function seedAdmin(c: PoolClient): Promise<SessionDTO> {
  const userId = randomUUID();
  await c.query(`INSERT INTO users (id, email, password_hash, role) VALUES ($1, $2, 'x', 'admin')`, [
    userId,
    `admin-${userId}@test.local`,
  ]);
  return { userId, role: "admin" };
}

type SeedOrderInput = {
  buyerType?: "guest" | "customer" | "reseller";
  origin?: "storefront" | "admin";
  createdAt?: string;
  userId?: string | null;
  email?: string;
};

async function seedOrder(c: PoolClient, input: SeedOrderInput = {}): Promise<string> {
  const email = input.email ?? `g-${randomUUID().slice(0, 8)}@test.local`;
  const buyerType = input.buyerType ?? "guest";
  const registered = buyerType !== "guest";
  const order = await c.query<{ id: string }>(
    `INSERT INTO orders (
       guest_email, user_id, buyer_type, access_token_hash, status, needs_attention,
       currency, subtotal, discount_total, total, price_audience, fx_rate_to_bob,
       created_at, origin
     ) VALUES ($1, $2, $3, $4, 'paid', false, 'BOB', 15, 0, 15, 'client', '6.960000', $5::timestamptz, $6)
     RETURNING id`,
    [
      registered ? null : email,
      input.userId ?? null,
      buyerType,
      createHash("sha256").update(randomUUID()).digest(),
      input.createdAt ?? new Date().toISOString(),
      input.origin ?? "storefront",
    ],
  );
  return order.rows[0].id;
}

async function seedUser(c: PoolClient, role: "customer" | "reseller"): Promise<string> {
  const userId = randomUUID();
  let authorizedBy: string | null = null;
  if (role === "reseller") {
    const adminId = randomUUID();
    await c.query(`INSERT INTO users (id, email, password_hash, role) VALUES ($1, $2, 'x', 'admin')`, [
      adminId,
      `admin-${adminId}@test.local`,
    ]);
    authorizedBy = adminId;
  }
  await c.query(
    `INSERT INTO users (id, email, password_hash, role, reseller_authorized_by, reseller_authorized_at)
     VALUES ($1, $2, 'x', $3, $4::uuid, CASE WHEN $4::uuid IS NULL THEN NULL ELSE now() END)`,
    [userId, `u-${userId}@test.local`, role, authorizedBy],
  );
  return userId;
}

async function seedProviderVariant(c: PoolClient, provider: string): Promise<{ variantId: string; productId: string }> {
  const slug = `prov-${randomUUID().slice(0, 8)}`;
  const product = await c.query<{ id: string }>(
    `INSERT INTO products (title, slug, status, description) VALUES ($1, $2, 'active', 't') RETURNING id`,
    [`P-${slug}`, slug],
  );
  const localProviderVariantId = randomUUID();
  await c.query(
    `INSERT INTO provider_variants (id, provider, external_price_id, cost) VALUES ($1, $2, $3, '3.0000')`,
    [localProviderVariantId, provider, `ext-${randomUUID()}`],
  );
  const variant = await c.query<{ id: string }>(
    `INSERT INTO product_variants (
       product_id, name, fulfillment_type, provider_variant_id, price_mode, list_price,
       is_enabled, price_client_bob_mode, price_client_bob_amount
     ) VALUES ($1, 'v-prov', 'provider_code', $2, 'fixed', '0', true, 'manual', '10.00')
     RETURNING id`,
    [product.rows[0].id, localProviderVariantId],
  );
  return { variantId: variant.rows[0].id, productId: product.rows[0].id };
}

async function seedOrderItem(c: PoolClient, orderId: string, variantId: string): Promise<void> {
  await c.query(
    `INSERT INTO order_items (order_id, variant_id, product_title, variant_name, fulfillment_type,
                              quantity, list_price, unit_price, line_total, fulfillment_status)
     VALUES ($1, $2, 'P', 'V', 'provider_code', 1, 10, 10, 10, 'pending')`,
    [orderId, variantId],
  );
}

test("filtra por comprador (guest/customer/reseller) y por origen (storefront/admin)", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const token = randomUUID().slice(0, 8);
    const guestId = await seedOrder(c, { buyerType: "guest", email: `g-${token}@test.local`, createdAt: at(10) });
    const customerId = await seedOrder(c, { buyerType: "customer", userId: await seedUser(c, "customer"), createdAt: at(11) });
    const resellerId = await seedOrder(c, {
      buyerType: "reseller",
      userId: await seedUser(c, "reseller"),
      origin: "admin",
      createdAt: at(12),
    });

    const guests = await listOrders(depsFor(c, admin), { buyerType: "guest", email: `g-${token}@test.local` });
    assert.equal(guests.ok, true);
    if (guests.ok) assert.deepEqual(guests.data.items.map((i) => i.id), [guestId]);
    if (guests.ok) assert.equal(guests.data.items[0]?.buyerType, "guest");

    const customers = await listOrders(depsFor(c, admin), { buyerType: "customer", limit: 50 });
    assert.equal(customers.ok, true);
    if (customers.ok) assert.ok(customers.data.items.some((i) => i.id === customerId));

    const manual = await listOrders(depsFor(c, admin), { origin: "admin", limit: 50 });
    assert.equal(manual.ok, true);
    if (manual.ok) {
      assert.ok(manual.data.items.some((i) => i.id === resellerId));
      assert.ok(manual.data.items.every((i) => i.origin === "admin"));
    }

    const storefront = await listOrders(depsFor(c, admin), { origin: "storefront", limit: 50 });
    assert.equal(storefront.ok, true);
    if (storefront.ok) {
      assert.ok(storefront.data.items.some((i) => i.id === guestId));
      assert.ok(!storefront.data.items.some((i) => i.id === resellerId));
    }
  });
});

test("filtra por proveedor y por producto/variante sin duplicar pedidos", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const vemper = await seedProviderVariant(c, "centralone");
    const zonamovie = await seedProviderVariant(c, "zonamovie");
    const orderVemper = await seedOrder(c, { createdAt: at(20) });
    const orderZona = await seedOrder(c, { createdAt: at(21) });
    const orderBoth = await seedOrder(c, { createdAt: at(22) });
    await seedOrderItem(c, orderVemper, vemper.variantId);
    await seedOrderItem(c, orderZona, zonamovie.variantId);
    // Dos ítems del mismo proveedor en un pedido: el resultado no se duplica.
    await seedOrderItem(c, orderBoth, vemper.variantId);
    await seedOrderItem(c, orderBoth, zonamovie.variantId);

    const byVemper = await listOrders(depsFor(c, admin), { provider: "centralone", limit: 50 });
    assert.equal(byVemper.ok, true);
    if (byVemper.ok) {
      const ids = byVemper.data.items.map((i) => i.id);
      assert.ok(ids.includes(orderVemper));
      assert.ok(ids.includes(orderBoth));
      assert.ok(!ids.includes(orderZona));
      assert.equal(new Set(ids).size, ids.length, "sin duplicados por múltiples ítems");
    }

    const byProduct = await listOrders(depsFor(c, admin), { productId: zonamovie.productId, limit: 50 });
    assert.equal(byProduct.ok, true);
    if (byProduct.ok) {
      const ids = byProduct.data.items.map((i) => i.id);
      assert.ok(ids.includes(orderZona));
      assert.ok(ids.includes(orderBoth));
      assert.ok(!ids.includes(orderVemper));
    }

    // También acepta el UUID de la variante.
    const byVariant = await listOrders(depsFor(c, admin), { productId: zonamovie.variantId, limit: 50 });
    assert.equal(byVariant.ok, true);
    if (byVariant.ok) {
      assert.ok(byVariant.data.items.some((i) => i.id === orderZona));
    }
  });
});

test("rechaza filtros inválidos: provider vacío, productId no-UUID, origen/buyerType desconocidos", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    for (const input of [
      { productId: "no-uuid" },
      { origin: "otro" },
      { buyerType: "mayorista" },
      { provider: "" },
    ]) {
      const result = await listOrders(depsFor(c, admin), input as never);
      assert.equal(result.ok, false, `debe rechazar ${JSON.stringify(input)}`);
    }
  });
});

test("keyset estable también con filtros nuevos", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const provider = await seedProviderVariant(c, "centralone");
    const ids: string[] = [];
    for (const minute of [30, 31, 32]) {
      const id = await seedOrder(c, { createdAt: at(minute), origin: "admin" });
      await seedOrderItem(c, id, provider.variantId);
      ids.push(id);
    }
    const seen: string[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < 10; page += 1) {
      const result = await listOrders(depsFor(c, admin), {
        provider: "centralone",
        origin: "admin",
        limit: 2,
        cursor,
      });
      assert.equal(result.ok, true);
      if (!result.ok) return;
      for (const item of result.data.items) {
        if (ids.includes(item.id)) seen.push(item.id);
      }
      cursor = result.data.nextCursor ?? undefined;
      if (!cursor) break;
    }
    assert.deepEqual(seen, [...ids].reverse());
  });
});
