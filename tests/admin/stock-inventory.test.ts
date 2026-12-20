/**
 * U3 — anulación y listado de inventario (AC-INV-10..13, AC-SEC-1..6).
 * PG real, TX + ROLLBACK por test.
 */
import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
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
  listInventory,
  listInventoryOptions,
  listStockUnits,
} from "../../src/features/admin/application/list-inventory.ts";
import { voidStockUnit } from "../../src/features/admin/application/void-stock-unit.ts";
import type { AdminDeps } from "../../src/features/admin/data/admin-mutation.ts";
import { ERROR_HTTP_STATUS } from "../../src/lib/errors/codes.ts";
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

function savepointPool(c: PoolClient): AdminDeps["pool"] {
  const wrapper = {
    query: (text: string, params?: unknown[]) => {
      if (text === "BEGIN") return c.query("SAVEPOINT inv");
      if (text === "COMMIT") return c.query("RELEASE SAVEPOINT inv");
      if (text === "ROLLBACK") return c.query("ROLLBACK TO SAVEPOINT inv");
      return c.query(text, params);
    },
    release: () => {},
  };
  return {
    connect: async () => wrapper,
    query: (text: string, params?: unknown[]) => c.query(text, params),
  } as unknown as AdminDeps["pool"];
}

function depsFor(client: PoolClient, session: SessionDTO | null): AdminDeps & { enterRequestScope: () => Promise<void> } {
  return {
    getSession: async () => session,
    getIp: async () => "203.0.113.11",
    pool: savepointPool(client),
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

async function seedVariant(
  c: PoolClient,
  opts: {
    title?: string;
    name?: string;
    manualFulfillmentType?: "account_pool" | "code_pool" | "manual_topup" | null;
  } = {},
): Promise<{ productId: string; variantId: string }> {
  const product = await c.query<{ id: string }>(
    `INSERT INTO products (title, slug, status, manual_fulfillment_type)
     VALUES ($1, $2, 'active', $3) RETURNING id::text AS id`,
    [
      opts.title ?? `Producto ${randomUUID().slice(0, 8)}`,
      `p-${randomUUID()}`,
      opts.manualFulfillmentType ?? null,
    ],
  );
  const variant = await c.query<{ id: string }>(
    `INSERT INTO product_variants (product_id, name, fulfillment_type, price_mode, list_price)
     VALUES ($1::uuid, $2, 'own_stock', 'fixed', 10) RETURNING id::text AS id`,
    [product.rows[0].id, opts.name ?? `Variante ${randomUUID().slice(0, 6)}`],
  );
  return { productId: product.rows[0].id, variantId: variant.rows[0].id };
}

async function seedUnit(
  c: PoolClient,
  variantId: string,
  status: "available" | "void" | "reserved" | "delivered",
  orderItemId: string | null = null,
): Promise<string> {
  const result = await c.query<{ id: string }>(
    `INSERT INTO stock_units (variant_id, payload_enc, content_hash, status, order_item_id, reserved_until, delivered_at)
     VALUES ($1::uuid, $2, $3, $4, $5::uuid, $6, $7)
     RETURNING id::text AS id`,
    [
      variantId,
      randomBytes(12),
      randomBytes(32),
      status,
      orderItemId,
      status === "reserved" ? new Date(Date.now() + 60_000).toISOString() : null,
      status === "delivered" ? new Date().toISOString() : null,
    ],
  );
  return result.rows[0].id;
}

async function seedOrderItem(c: PoolClient, variantId: string, itemStatus: "reserved" | "delivered"): Promise<string> {
  const order = await c.query<{ id: string }>(
    `INSERT INTO orders (guest_email, buyer_type, access_token_hash, status, currency,
                         subtotal, discount_total, total, price_audience, fx_rate_to_bob)
     VALUES ($1, 'guest', $2, 'paid', 'BOB', 10, 0, 10, 'client', '6.960000') RETURNING id::text AS id`,
    [`g-${randomUUID().slice(0, 8)}@test.local`, createHash("sha256").update(randomUUID()).digest()],
  );
  const item = await c.query<{ id: string }>(
    `INSERT INTO order_items (order_id, variant_id, product_title, variant_name, fulfillment_type,
                              quantity, list_price, unit_price, line_total, fulfillment_status)
     VALUES ($1::uuid, $2::uuid, 'Producto', 'Variante', 'own_stock', 1, 10, 10, 10, $3)
     RETURNING id::text AS id`,
    [order.rows[0].id, variantId, itemStatus],
  );
  return item.rows[0].id;
}

test("anular available ⇒ void con motivo y audit sin contenido", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const { variantId } = await seedVariant(c);
    const unitId = await seedUnit(c, variantId, "available");
    const result = await voidStockUnit(depsFor(c, admin), { unitId, reason: " código duplicado " });
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.deepEqual(result.data, { id: unitId, status: "void" });

    const row = await c.query<{ status: string; void_reason: string | null; order_item_id: string | null }>(
      `SELECT status, void_reason, order_item_id FROM stock_units WHERE id = $1::uuid`,
      [unitId],
    );
    assert.deepEqual(row.rows[0], { status: "void", void_reason: "código duplicado", order_item_id: null });

    const audit = await c.query<{ after: Record<string, unknown> }>(
      `SELECT after FROM audit_log WHERE entity_id = $1 AND action = 'stock.unit.void'`,
      [unitId],
    );
    assert.equal(audit.rows.length, 1);
    assert.equal(audit.rows[0].after.status, "void");
    assert.equal(audit.rows[0].after.void_reason, "código duplicado");
  });
});

test("reserved/delivered ⇒ 409; motivo vacío ⇒ 422; inexistente ⇒ 404", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const { variantId } = await seedVariant(c);
    const reservedItem = await seedOrderItem(c, variantId, "reserved");
    const reserved = await seedUnit(c, variantId, "reserved", reservedItem);
    const reservedResult = await voidStockUnit(depsFor(c, admin), { unitId: reserved, reason: "x" });
    assert.equal(reservedResult.ok, false);
    if (!reservedResult.ok) assert.equal(reservedResult.error.code, "STOCK_UNIT_NOT_VOIDABLE");

    const deliveredItem = await seedOrderItem(c, variantId, "delivered");
    const delivered = await seedUnit(c, variantId, "delivered", deliveredItem);
    const deliveredResult = await voidStockUnit(depsFor(c, admin), { unitId: delivered, reason: "x" });
    assert.equal(deliveredResult.ok, false);
    if (!deliveredResult.ok) assert.equal(ERROR_HTTP_STATUS[deliveredResult.error.code as "STOCK_UNIT_NOT_VOIDABLE"], 409);

    const free = await seedUnit(c, variantId, "available");
    const empty = await voidStockUnit(depsFor(c, admin), { unitId: free, reason: "   " });
    assert.equal(empty.ok, false);
    if (!empty.ok) assert.equal(empty.error.code, "STOCK_VOID_REASON_REQUIRED");

    const missing = await voidStockUnit(depsFor(c, admin), { unitId: randomUUID(), reason: "x" });
    assert.equal(missing.ok, false);
    if (!missing.ok) assert.equal(missing.error.code, "STOCK_UNIT_NOT_FOUND");
  });
});

test("authz: sin sesión 401, customer 403, campo extra 422 (AC-SEC-1..5)", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const { variantId } = await seedVariant(c);
    const unitId = await seedUnit(c, variantId, "available");

    const anonymous = await voidStockUnit(depsFor(c, null), { unitId, reason: "x" });
    assert.equal(anonymous.ok, false);
    if (!anonymous.ok) assert.equal(anonymous.error.code, "UNAUTHENTICATED");

    const customer = await voidStockUnit(depsFor(c, { userId: randomUUID(), role: "customer" }), { unitId, reason: "x" });
    assert.equal(customer.ok, false);
    if (!customer.ok) assert.equal(customer.error.code, "FORBIDDEN");

    const extra = await voidStockUnit(depsFor(c, admin), { unitId, reason: "x", status: "delivered" } as never);
    assert.equal(extra.ok, false);
    if (!extra.ok) assert.equal(extra.error.code, "VALIDATION_FAILED");

    const row = await c.query<{ status: string }>(`SELECT status FROM stock_units WHERE id = $1::uuid`, [unitId]);
    assert.equal(row.rows[0].status, "available");
  });
});

test("listado: umbral desde store_settings y sin payload/hash en el DTO", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const title = `Listado ${randomUUID().slice(0, 8)}`;
    const { variantId } = await seedVariant(c, { title });
    await seedUnit(c, variantId, "available");
    await seedUnit(c, variantId, "available");
    await seedUnit(c, variantId, "delivered", await seedOrderItem(c, variantId, "delivered"));
    await c.query(`UPDATE store_settings SET low_stock_threshold = 3 WHERE id = true`);

    const two = await listInventory(depsFor(c, admin), { limit: 100, q: title });
    assert.equal(two.ok, true);
    if (!two.ok) return;
    const low = two.data.items.find((item) => item.variantId === variantId);
    assert.ok(low);
    assert.equal(low.available, 2);
    assert.equal(low.delivered, 1);
    assert.equal(low.lowStockThreshold, 3);
    assert.equal(low.isLowStock, true, "2 < 3 ⇒ stock bajo");
    assert.doesNotMatch(JSON.stringify(low), /payload|hash/i);

    await c.query(`UPDATE store_settings SET low_stock_threshold = 2 WHERE id = true`);
    const raised = await listInventory(depsFor(c, admin), { limit: 100, q: title });
    assert.equal(raised.ok, true);
    if (!raised.ok) return;
    const same = raised.data.items.find((item) => item.variantId === variantId);
    assert.equal(same?.isLowStock, false, "cambiar el setting cambia isLowStock");

    const units = await listStockUnits(depsFor(c, admin), { variantId });
    assert.equal(units.ok, true);
    if (!units.ok) return;
    assert.equal(units.data.length, 3);
    for (const unit of units.data) {
      assert.deepEqual(Object.keys(unit).sort(), [
        "batchId",
        "createdAt",
        "deliveredAt",
        "id",
        "status",
        "variantId",
        "voidReason",
      ]);
    }

    const anonymous = await listInventory(depsFor(c, null), {});
    assert.equal(anonymous.ok, false);
    if (!anonymous.ok) assert.equal(anonymous.error.code, "UNAUTHENTICATED");
  });
});

test("AC-INV-10: la búsqueda filtra en el servidor, sin comodines y con límite de largo", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const tag = randomUUID().slice(0, 8);
    const gift = await seedVariant(c, { title: `Gift Card ${tag}`, name: `Digital ${tag}` });
    const game = await seedVariant(c, { title: `Juego ${tag}`, name: `Steam ${tag}` });

    const byTag = await listInventory(depsFor(c, admin), { q: tag, limit: 100 });
    assert.equal(byTag.ok, true);
    if (!byTag.ok) return;
    // La base es compartida: se compara solo lo sembrado acá.
    assert.deepEqual(
      byTag.data.items.map((item) => item.variantId).sort(),
      [gift.variantId, game.variantId].sort(),
    );

    const byProduct = await listInventory(depsFor(c, admin), { q: `gift card ${tag.toUpperCase()}`, limit: 100 });
    assert.equal(byProduct.ok, true);
    if (!byProduct.ok) return;
    assert.deepEqual(byProduct.data.items.map((item) => item.variantId), [gift.variantId], "case-insensitive por título");

    const byVariant = await listInventory(depsFor(c, admin), { q: `steam ${tag}`, limit: 100 });
    assert.equal(byVariant.ok, true);
    if (!byVariant.ok) return;
    assert.deepEqual(byVariant.data.items.map((item) => item.variantId), [game.variantId], "también busca por nombre de variante");

    // `%` y `_` son texto, no comodines de SQL.
    const wildcard = await listInventory(depsFor(c, admin), { q: "%", limit: 100 });
    assert.equal(wildcard.ok, true);
    if (!wildcard.ok) return;
    assert.deepEqual(wildcard.data.items, []);

    const tooLong = await listInventory(depsFor(c, admin), { q: "x".repeat(81), limit: 100 });
    assert.equal(tooLong.ok, false);
    if (!tooLong.ok) assert.equal(tooLong.error.code, "VALIDATION_FAILED");
  });
});

test("AC-INV-3: el selector del import trae el catálogo completo, no la página visible", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const tag = randomUUID().slice(0, 8);
    const early = await seedVariant(c, { title: `Aaa ${tag}`, name: "Primera" });
    await c.query(`UPDATE product_variants SET position = -1 WHERE id = $1::uuid`, [early.variantId]);
    const late = await seedVariant(c, { title: `Zzz ${tag}`, name: "Última" });

    // Con paginación de 1, la variante sembrada queda fuera de la primera página.
    const firstPage = await listInventory(depsFor(c, admin), { limit: 1 });
    assert.equal(firstPage.ok, true);
    if (!firstPage.ok) return;
    assert.equal(
      firstPage.data.items.some((item) => item.variantId === late.variantId),
      false,
      "fixture: la variante no está en la primera página",
    );

    const account = await seedVariant(c, {
      title: `Cuentas ${tag}`,
      name: "Cuenta",
      manualFulfillmentType: "account_pool",
    });
    const options = await listInventoryOptions(depsFor(c, admin), { limit: 500 });
    assert.equal(options.ok, true);
    if (!options.ok) return;
    const option = options.data.find((item) => item.variantId === late.variantId);
    assert.ok(option, "el selector ve variantes fuera de la página cargada");
    assert.equal(option.label, `Zzz ${tag} · Última`);
    assert.equal(option.manualFulfillmentType, null);
    assert.deepEqual(Object.keys(option).sort(), ["label", "manualFulfillmentType", "variantId"]);

    const accountOption = options.data.find((item) => item.variantId === account.variantId);
    assert.ok(accountOption, "la variante account_pool aparece en el selector");
    assert.equal(accountOption.manualFulfillmentType, "account_pool");

    const tooMany = await listInventoryOptions(depsFor(c, admin), { limit: 501 });
    assert.equal(tooMany.ok, false);
    if (!tooMany.ok) assert.equal(tooMany.error.code, "VALIDATION_FAILED");

    const anonymous = await listInventoryOptions(depsFor(c, null), {});
    assert.equal(anonymous.ok, false);
    if (!anonymous.ok) assert.equal(anonymous.error.code, "UNAUTHENTICATED");
  });
});
