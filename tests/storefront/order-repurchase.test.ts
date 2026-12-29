/**
 * AC-R3-2 — GET /api/orders/[token]/repurchase: contrato, autorización por
 * token, solo lectura, rate limit, precio actual y headers de privacidad.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import {
  ensureSchemaOnce,
  isHappyPathAvailable,
  resolveTestDatabaseUrl,
} from "../../scripts/pg-test-harness.mjs";
import { __endPoolForTests, getPool } from "../../src/lib/db/pool.ts";
import { GET } from "../../src/app/api/orders/[token]/repurchase/route.ts";
import { __resetCheckoutRateLimits } from "../../src/features/checkout/lib/rate-limit.ts";
import { generateOpaqueToken } from "../../src/lib/tokens/opaque-token.ts";
import { issueEmailDeliveryToken } from "../../src/features/checkout/lib/order-access.ts";

process.env.PLAYNEX_DB_HARNESS = "1";

const hasDb = isHappyPathAvailable();
const created = { orders: [] as string[], products: [] as string[] };

before(async () => {
  if (!hasDb) return;
  const url = resolveTestDatabaseUrl();
  assert.ok(url);
  ensureSchemaOnce(url);
  process.env.DATABASE_URL = url;
  // USD vendible: el display de recompra usa la cookie USD de los requests.
  await getPool().query(`UPDATE payment_methods SET is_enabled = true WHERE code = 'binance_pay'`);
});

after(async () => {
  if (hasDb) {
    const pool = getPool();
    await pool.query(`UPDATE payment_methods SET is_enabled = false WHERE code = 'binance_pay'`);
    for (const orderId of created.orders) {
      await pool.query("DELETE FROM order_items WHERE order_id = $1", [orderId]);
      await pool.query("DELETE FROM payments WHERE order_id = $1", [orderId]);
      await pool.query("DELETE FROM order_access_tokens WHERE order_id = $1", [orderId]);
      await pool.query("DELETE FROM orders WHERE id = $1", [orderId]);
    }
    for (const productId of created.products) {
      await pool.query("DELETE FROM product_variants WHERE product_id = $1", [productId]);
      await pool.query("DELETE FROM products WHERE id = $1", [productId]);
    }
  }
  delete process.env.DATABASE_URL;
  delete process.env.PLAYNEX_DB_HARNESS;
  await __endPoolForTests();
});

async function seedVariant(
  opts: { usdAmount?: string; disabled?: boolean; productStatus?: string } = {},
): Promise<{ variantId: string; productId: string }> {
  const pool = getPool();
  const slug = `rep-${randomUUID().slice(0, 8)}`;
  const product = await pool.query<{ id: string }>(
    `INSERT INTO products (title, slug, status, description)
     VALUES ($1, $2, $3, 't') RETURNING id`,
    [`Rep ${slug}`, slug, opts.productStatus ?? "active"],
  );
  const productId = product.rows[0].id;
  created.products.push(productId);
  const variant = await pool.query<{ id: string }>(
    `INSERT INTO product_variants (
       product_id, name, fulfillment_type, price_mode, list_price, is_enabled,
       price_client_usd_mode, price_client_usd_amount, price_base_usd) VALUES ($1, 'Variante 1', 'manual_chat', 'fixed', 10.00, $2, 'manual', $3::numeric, $3::numeric)
     RETURNING id`,
    [productId, !opts.disabled, opts.usdAmount ?? "12.50"],
  );
  return { variantId: variant.rows[0].id, productId };
}

async function seedOrder(): Promise<{ orderId: string; token: string }> {
  const { plaintext, hash } = generateOpaqueToken();
  const result = await getPool().query<{ id: string }>(
    `INSERT INTO orders (
       user_id, guest_email, buyer_type, access_token_hash, status,
       currency, subtotal, discount_total, total, expires_at,
       price_audience, fx_rate_to_bob
     ) VALUES (
       NULL, 'rep@test.local', 'guest', $1, 'expired',
       'BOB', 10.00, 0, 10.00, now() - interval '1 minute',
       'client', 6.960000
     ) RETURNING id`,
    [hash],
  );
  const orderId = result.rows[0].id;
  created.orders.push(orderId);
  return { orderId, token: plaintext };
}

async function seedItem(
  orderId: string,
  variantId: string,
  opts: { quantity?: number; inputData?: unknown; unitPrice?: string; title?: string } = {},
): Promise<void> {
  const qty = opts.quantity ?? 1;
  const unit = opts.unitPrice ?? "1.00";
  const lineTotal = (Number(unit) * qty).toFixed(2);
  await getPool().query(
    `INSERT INTO order_items (
       order_id, variant_id, product_title, variant_name, fulfillment_type,
       quantity, list_price, unit_price, line_total, input_data
     ) VALUES ($1, $2, $3, 'Variante 1', 'manual_chat', $4, $5::numeric, $5::numeric, $6::numeric, $7::jsonb)`,
    [orderId, variantId, opts.title ?? "Producto", qty, unit, lineTotal, JSON.stringify(opts.inputData ?? { email: "x@test.local" })],
  );
}

function request(token: string): Request {
  return new Request(`http://localhost/api/orders/${encodeURIComponent(token)}/repurchase`, {
    method: "GET",
    headers: { accept: "application/json", cookie: "playnex_currency=USD" },
  });
}

function context(token: string) {
  return { params: Promise.resolve({ token }) };
}

test("recompra rate limit 429", { skip: !hasDb }, async () => {
  const { token } = await seedOrder();
  __resetCheckoutRateLimits();
  let last: Response | null = null;
  for (let i = 0; i < 31; i += 1) {
    last = await GET(request(token), context(token));
  }
  assert.ok(last);
  assert.equal(last.status, 429);
  const body = await last.json();
  assert.equal(body.code, "RATE_LIMITED");
  assert.ok(last.headers.get("Retry-After"));
  __resetCheckoutRateLimits();
});

test("token inválido devuelve 404 uniforme", { skip: !hasDb }, async () => {
  __resetCheckoutRateLimits();
  const tokens = ["", "no-existe", "x".repeat(300)];
  const bodies: Array<Record<string, unknown>> = [];
  for (const token of tokens) {
    const res = await GET(request(token), context(token));
    assert.equal(res.status, 404, token.slice(0, 10));
    const body = await res.json();
    assert.equal(body.code, "ORDER_NOT_FOUND");
    assert.equal(body.status, 404);
    bodies.push(body);
  }
  const strip = (body: Record<string, unknown>) => {
    const rest = { ...body };
    delete rest.correlationId;
    return rest;
  };
  assert.deepEqual(strip(bodies[0]), strip(bodies[1]));
  assert.deepEqual(strip(bodies[0]), strip(bodies[2]));
  __resetCheckoutRateLimits();
});

test("headers no-store no-referrer noindex", { skip: !hasDb }, async () => {
  __resetCheckoutRateLimits();
  const { token } = await seedOrder();
  const res = await GET(request(token), context(token));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("Cache-Control"), "no-store");
  assert.equal(res.headers.get("Referrer-Policy"), "no-referrer");
  assert.equal(res.headers.get("X-Robots-Tag"), "noindex");
  assert.match(res.headers.get("content-type") ?? "", /application\/json/);
  const missing = await GET(request("no-existe"), context("no-existe"));
  assert.equal(missing.status, 404);
  assert.equal(missing.headers.get("Cache-Control"), "no-store");
  assert.equal(missing.headers.get("Referrer-Policy"), "no-referrer");
  assert.equal(missing.headers.get("X-Robots-Tag"), "noindex");
  __resetCheckoutRateLimits();
});

test("allowlist exacta de respuesta de recompra", { skip: !hasDb }, async () => {
  __resetCheckoutRateLimits();
  const { variantId } = await seedVariant({ usdAmount: "12.50" });
  const { orderId, token } = await seedOrder();
  await seedItem(orderId, variantId, { quantity: 2, inputData: { email: "a@b.c" } });

  const res = await GET(request(token), context(token));
  assert.equal(res.status, 200);
  const body = await res.json();
  const data = body.data;
  assert.equal(data.skippedCount, 0);
  assert.equal(data.lines.length, 1);
  const line = data.lines[0];
  assert.deepEqual(Object.keys(line).sort(), ["display", "inputData", "quantity", "variantId"]);
  assert.deepEqual(Object.keys(line.display).sort(), [
    "imageUrl",
    "productId",
    "productTitle",
    "unitPriceAmount",
    "variantName",
  ]);
  assert.equal(line.variantId, variantId);
  assert.equal(line.quantity, 2);
  assert.deepEqual(line.inputData, { email: "a@b.c" });
  assert.equal(line.display.unitPriceAmount, "12.50");
  const serialized = JSON.stringify(body);
  for (const forbidden of [
    "cost",
    "cost_currency",
    "guest_email",
    "guestEmail",
    "access_token_hash",
    "deliveries",
    "raw_confirmation",
    "idempotency_key",
    "payment",
  ]) {
    assert.equal(serialized.includes(forbidden), false, forbidden);
  }
  __resetCheckoutRateLimits();
});

test("recompra funciona con token de enlace de correo vigente", { skip: !hasDb }, async () => {
  __resetCheckoutRateLimits();
  const { variantId } = await seedVariant();
  const { orderId } = await seedOrder();
  await seedItem(orderId, variantId);
  const email = await issueEmailDeliveryToken(getPool(), { orderId });
  const res = await GET(request(email.plaintext), context(email.plaintext));
  assert.equal(res.status, 200);
  assert.equal((await res.json()).data.lines.length, 1);
  __resetCheckoutRateLimits();
});

test("recompra es solo lectura y no toca stock", { skip: !hasDb }, async () => {
  __resetCheckoutRateLimits();
  const { variantId } = await seedVariant();
  const { orderId, token } = await seedOrder();
  await seedItem(orderId, variantId);
  const pool = getPool();
  const counts = async () => {
    const result: Record<string, number> = {};
    for (const table of ["orders", "order_items", "payments", "stock_units", "products", "product_variants"]) {
      const row = await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${table}`);
      result[table] = row.rows[0].n;
    }
    return result;
  };
  const before = await counts();
  const statusBefore = await pool.query(`SELECT status FROM orders WHERE id = $1`, [orderId]);
  const res = await GET(request(token), context(token));
  assert.equal(res.status, 200);
  assert.deepEqual(await counts(), before);
  const statusAfter = await pool.query(`SELECT status FROM orders WHERE id = $1`, [orderId]);
  assert.equal(statusAfter.rows[0].status, statusBefore.rows[0].status);
  __resetCheckoutRateLimits();
});

test("precio display es actual no snapshot", { skip: !hasDb }, async () => {
  __resetCheckoutRateLimits();
  const { variantId } = await seedVariant({ usdAmount: "12.50" });
  const { orderId, token } = await seedOrder();
  await seedItem(orderId, variantId, { unitPrice: "1.00" });
  const first = await GET(request(token), context(token));
  assert.equal(first.status, 200);
  assert.equal((await first.json()).data.lines[0].display.unitPriceAmount, "12.50");

  await getPool().query(
    `UPDATE product_variants SET price_base_usd = 15.75 WHERE id = $1`,
    [variantId],
  );
  const second = await GET(request(token), context(token));
  assert.equal(second.status, 200);
  assert.equal((await second.json()).data.lines[0].display.unitPriceAmount, "15.75");
  __resetCheckoutRateLimits();
});

test("filas corruptas se omiten con skippedCount", { skip: !hasDb }, async () => {
  __resetCheckoutRateLimits();
  const good = await seedVariant({ usdAmount: "12.50" });
  const disabled = await seedVariant({ disabled: true });
  const { orderId, token } = await seedOrder();
  await seedItem(orderId, good.variantId);
  await seedItem(orderId, good.variantId, { inputData: [] });
  await seedItem(orderId, disabled.variantId);
  const res = await GET(request(token), context(token));
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.data.lines.length, 1);
  assert.equal(body.data.lines[0].variantId, good.variantId);
  assert.equal(body.data.skippedCount, 2);
  __resetCheckoutRateLimits();
});
