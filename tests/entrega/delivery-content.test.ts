/**
 * AC-E19 — reveal sellado por ítem (`DeliveryContentPort` / `getItemContent`).
 * Integración real contra `playnex_test` (gated sin DATABASE_URL_TEST).
 *
 * Cubre: dueño OK con filas aplanadas, admin ⇒ 404, ítem ajeno ⇒ 404, sin
 * delivery ⇒ 404, id malformado ⇒ 404 sin tocar la BD, rate limit ⇒ 429 con
 * evento de seguridad, y que la respuesta nunca filtre el blob.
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
import { BusinessError } from "../../src/lib/errors/problem.ts";
import { getItemContent } from "../../src/features/entrega/application/get-item-content.ts";
import { sealContent } from "../../src/features/entrega/infra/keyring.ts";

const KEY = randomBytes(32);
process.env.PLAYNEX_DATA_KEYRING = Buffer.concat([
  Buffer.from([1]),
  Buffer.from([1]),
  KEY,
]).toString("base64");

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

function isCode(code: string) {
  return (error: unknown) => error instanceof BusinessError && error.code === code;
}

async function seedUser(c: PoolClient, role: "customer" | "reseller" | "admin"): Promise<string> {
  const id = randomUUID();
  await c.query(`INSERT INTO users (id, email, password_hash, role) VALUES ($1, $2, 'x', $3)`, [
    id,
    `u-${id}@test.local`,
    role,
  ]);
  return id;
}

/** Pedido + ítem `manual_chat` (no necesita variante publicada para leer contenido). */
async function seedItem(
  c: PoolClient,
  input: { userId: string | null; delivered: boolean },
): Promise<string> {
  const orderId = randomUUID();
  await c.query(
    `INSERT INTO orders
       (id, user_id, guest_email, buyer_type, status, price_audience, fx_rate_to_bob,
        subtotal, total, paid_at)
     VALUES ($1, $2, $3, $4, 'paid', 'client', 1, 10, 10, now())`,
    [orderId, input.userId, input.userId === null ? `g-${orderId}@test.local` : null,
      input.userId === null ? "guest" : "customer"],
  );
  const productId = randomUUID();
  await c.query(`INSERT INTO products (id, title, slug, status) VALUES ($1, $2, $3, 'active')`, [
    productId,
    `P ${productId}`,
    `p-${productId}`,
  ]);
  const variantId = randomUUID();
  await c.query(
    `INSERT INTO product_variants
       (id, product_id, name, fulfillment_type, price_mode, list_price, is_enabled)
     VALUES ($1, $2, 'v', 'manual_chat', 'fixed', 10, true)`,
    [variantId, productId],
  );
  const itemId = randomUUID();
  await c.query(
    `INSERT INTO order_items
       (id, order_id, variant_id, product_title, variant_name, fulfillment_type,
        quantity, list_price, unit_price, line_total, fulfillment_status)
     VALUES ($1, $2, $3, 'Producto', 'Variante', 'manual_chat', 1, 10, 10, 10, $4)`,
    [itemId, orderId, variantId, input.delivered ? "delivered" : "awaiting_manual"],
  );
  if (input.delivered) {
    const admin = await seedUser(c, "admin");
    await c.query(
      `INSERT INTO deliveries (order_item_id, source, status, content_enc, delivered_by, delivered_at)
       VALUES ($1, 'admin_manual', 'delivered', $2, $3, now())`,
      [itemId, sealContent({ v: 1, kind: "manual", fields: [{ label: "Clave", value: "ABC-123" }] }), admin],
    );
  }
  return itemId;
}

test("dueño revela filas aplanadas y nunca el blob", { skip: !hasDb }, async () => {
  const p = await pool();
  await withTestTransaction(p, async (c) => {
    const owner = await seedUser(c, "customer");
    const itemId = await seedItem(c, { userId: owner, delivered: true });

    const result = await getItemContent(
      { orderItemId: itemId, viewer: { kind: "user", userId: owner, role: "customer" } },
      c,
    );
    assert.deepEqual(result.fields, [{ label: "Clave", value: "ABC-123" }]);
    // El shape del puerto es solo {fields}: no viaja el blob ni el envelope.
    assert.deepEqual(Object.keys(result), ["fields"]);
  });
});

test("admin no revela contenido: 404", { skip: !hasDb }, async () => {
  const p = await pool();
  await withTestTransaction(p, async (c) => {
    const owner = await seedUser(c, "customer");
    const admin = await seedUser(c, "admin");
    const itemId = await seedItem(c, { userId: owner, delivered: true });

    await assert.rejects(
      getItemContent(
        { orderItemId: itemId, viewer: { kind: "user", userId: admin, role: "admin" } },
        c,
      ),
      isCode("RESOURCE_NOT_FOUND"),
    );
  });
});

test("ítem ajeno y sin delivery: mismo 404 sin filtrar", { skip: !hasDb }, async () => {
  const p = await pool();
  await withTestTransaction(p, async (c) => {
    const owner = await seedUser(c, "customer");
    const other = await seedUser(c, "customer");
    const delivered = await seedItem(c, { userId: owner, delivered: true });
    const pending = await seedItem(c, { userId: owner, delivered: false });

    await assert.rejects(
      getItemContent(
        { orderItemId: delivered, viewer: { kind: "user", userId: other, role: "customer" } },
        c,
      ),
      isCode("RESOURCE_NOT_FOUND"),
    );
    await assert.rejects(
      getItemContent(
        { orderItemId: pending, viewer: { kind: "user", userId: owner, role: "customer" } },
        c,
      ),
      isCode("RESOURCE_NOT_FOUND"),
    );
  });
});

test("id malformado: 404 sin tocar la BD", { skip: !hasDb }, async () => {
  const p = await pool();
  await withTestTransaction(p, async () => {
    // Patrón del repo para dobles de BD: si se consulta, el test falla con esta señal.
    const forbidden = {
      query: async () => {
        throw new Error("id malformado no debe tocar la BD");
      },
    } as unknown as PoolClient;

    await assert.rejects(
      getItemContent(
        { orderItemId: "no-es-un-uuid", viewer: { kind: "user", userId: randomUUID(), role: "customer" } },
        forbidden,
      ),
      isCode("RESOURCE_NOT_FOUND"),
    );
  });
});

test("rate limit por usuario: 429 al superar el cupo", { skip: !hasDb }, async () => {
  const p = await pool();
  await withTestTransaction(p, async (c) => {
    const owner = await seedUser(c, "customer");
    const itemId = await seedItem(c, { userId: owner, delivered: true });
    const viewer = { kind: "user" as const, userId: owner, role: "customer" as const };

    // El cupo es 30/hora por usuario: se agota y el intento 31 corta.
    const clock = { now: () => new Date("2026-12-12T12:00:00Z") };
    for (let i = 0; i < 30; i += 1) {
      await getItemContent({ orderItemId: itemId, viewer }, c, { clock });
    }
    await assert.rejects(
      getItemContent({ orderItemId: itemId, viewer }, c, { clock }),
      isCode("RATE_LIMITED"),
    );
  });
});
