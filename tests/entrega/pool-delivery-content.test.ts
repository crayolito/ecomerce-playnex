/**
 * S6 — lo que ve el comprador de un producto inmediato de Cuentas o Códigos,
 * desde la importación real hasta la vista del pedido. Legado sin tipo intacto.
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
} from "../../scripts/pg-test-harness.mjs";
import { withSavepointPool } from "../helpers/pg-savepoint-pool.ts";
import { importStock } from "../../src/features/admin/application/import-stock.ts";
import type { AdminDeps } from "../../src/features/admin/data/admin-mutation.ts";
import { MAX_QTY_PER_LINE } from "../../src/features/checkout/lib/contract.ts";
import { reserveOwnStock } from "../../src/features/checkout/lib/stock.ts";
import { consumeRelease } from "../../src/features/entrega/application/consume-release.ts";
import { getItemContent } from "../../src/features/entrega/application/get-item-content.ts";
import { getOrderDeliveryView } from "../../src/features/entrega/application/get-order-delivery-view.ts";
import { VIEW_MAX_ROWS } from "../../src/features/entrega/domain/content-envelope.ts";

process.env.PLAYNEX_DATA_KEYRING = Buffer.concat([Buffer.from([1]), Buffer.from([1]), randomBytes(32)]).toString("base64");
const dbTest = isHappyPathAvailable() ? test : test.skip;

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
  await sharedPool?.end();
});

async function seedUser(c: PoolClient, role: "admin" | "customer"): Promise<string> {
  const id = randomUUID();
  await c.query(`INSERT INTO users (id, email, password_hash, role) VALUES ($1, $2, 'x', $3)`, [
    id,
    `${id}@test.local`,
    role,
  ]);
  return id;
}

async function deliver(type: "account_pool" | "code_pool" | null, text: string, quantity: number) {
  return withSavepointPool(await testPool(), async (db, c) => {
    const admin = await seedUser(c, "admin");
    const buyer = await seedUser(c, "customer");
    const deps: AdminDeps = {
      getSession: async () => ({ userId: admin, role: "admin" }),
      getIp: async () => null,
      pool: db,
      invalidate: () => {},
      securitySink: () => {},
    };
    const product = await c.query<{ id: string }>(
      `INSERT INTO products (title, slug, status, manual_fulfillment_type) VALUES ('P', $1, 'active', $2) RETURNING id`,
      [`p-${randomUUID()}`, type],
    );
    const variantId = (
      await c.query<{ id: string }>(
        `INSERT INTO product_variants (product_id, name, fulfillment_type, price_mode, list_price, is_enabled)
         VALUES ($1, 'Estándar', 'own_stock', 'fixed', 10, true) RETURNING id`,
        [product.rows[0].id],
      )
    ).rows[0].id;
    const imported = await importStock(deps, { variantId, text });
    assert.ok(imported.ok, JSON.stringify(imported));
    assert.equal(imported.data.valid, quantity);

    const orderId = (
      await c.query<{ id: string }>(
        `INSERT INTO orders (user_id, buyer_type, status, price_audience, fx_rate_to_bob, subtotal, total, paid_at)
         VALUES ($1, 'customer', 'paid', 'client', 1, 10, 10, now()) RETURNING id`,
        [buyer],
      )
    ).rows[0].id;
    const itemId = (
      await c.query<{ id: string }>(
        `INSERT INTO order_items (order_id, variant_id, product_title, variant_name, fulfillment_type,
           quantity, list_price, unit_price, line_total, fulfillment_status)
         VALUES ($1, $2, 'P', 'Estándar', 'own_stock', $3::int, 10, 10, 10 * $3::int, 'reserved') RETURNING id`,
        [orderId, variantId, quantity],
      )
    ).rows[0].id;
    await reserveOwnStock({ db: c, variantId, orderItemId: itemId, quantity, reservedUntil: new Date(Date.now() + 600_000) });
    assert.equal((await consumeRelease(c, { payload: { orderId, via: "test" } })).delivered, 1);

    const viewer = { kind: "user", userId: buyer, role: "customer" } as const;
    const view = await getOrderDeliveryView({ orderId, viewer }, c);
    const revealed = await getItemContent({ orderItemId: itemId, viewer }, c);
    assert.deepEqual(revealed.fields, view.items[0].content);
    const stranger = await seedUser(c, "customer");
    await assert.rejects(
      getItemContent({ orderItemId: itemId, viewer: { kind: "user", userId: stranger, role: "customer" } }, c),
      { code: "RESOURCE_NOT_FOUND" },
    );
    return revealed.fields;
  });
}

const accounts = (n: number) => ["Correo,Contraseña", ...Array.from({ length: n }, (_, i) => `u${i}@test.local,p${i}`)].join("\n");
const codes = (n: number) => Array.from({ length: n }, (_, i) => `C-${i}`).join("\n");

test("S6: la cantidad máxima de checkout entra en la vista de una cuenta", () => {
  assert.ok(MAX_QTY_PER_LINE * 2 <= VIEW_MAX_ROWS);
});

dbTest("S6: una cuenta se muestra como Correo y Contraseña, en ese orden", async () => {
  assert.deepEqual(await deliver("account_pool", accounts(1), 1), [
    { label: "Correo", value: "u0@test.local" },
    { label: "Contraseña", value: "p0" },
  ]);
});

dbTest("S6: un código se muestra como Código", async () => {
  assert.deepEqual(await deliver("code_pool", "C-1", 1), [{ label: "Código", value: "C-1" }]);
});

dbTest("S6: varias unidades llevan etiquetas numeradas y únicas", async () => {
  assert.deepEqual(await deliver("account_pool", accounts(2), 2), [
    { label: "Unidad 1 · Correo", value: "u0@test.local" },
    { label: "Unidad 1 · Contraseña", value: "p0" },
    { label: "Unidad 2 · Correo", value: "u1@test.local" },
    { label: "Unidad 2 · Contraseña", value: "p1" },
  ]);
  assert.deepEqual((await deliver("code_pool", codes(2), 2)).map((row) => row.label), ["Código 1", "Código 2"]);
});

dbTest("S6: un pedido manual grande muestra todas las unidades entregadas", async () => {
  const rows = await deliver("account_pool", accounts(30), 30);
  assert.equal(rows.length, 60);
  assert.deepEqual(rows[59], { label: "Unidad 30 · Contraseña", value: "p29" });
});

dbTest("regresión: own_stock legado sin tipo conserva orden, etiquetas y tope", async () => {
  assert.deepEqual((await deliver(null, accounts(2), 2)).map((row) => row.label), [
    "Contraseña",
    "Correo",
    "Contraseña",
    "Correo",
  ]);
  assert.equal((await deliver(null, codes(60), 60)).length, VIEW_MAX_ROWS);
});
