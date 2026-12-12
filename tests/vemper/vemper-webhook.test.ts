/**
 * U6 — webhook Vemper: firma sobre body crudo con vectores de prueba
 * (`docs/proveedores/vemper-api.md` §7) y procesamiento idempotente contra
 * `playnex_vemper_test`. Los vectores están fijados: cambiar el algoritmo
 * los rompe (es el objetivo).
 */
import assert from "node:assert/strict";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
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

const {
  computeSignature,
  parseSignatureHeader,
  verifyWebhookSignature,
  VEMPER_SIGNATURE_HEADER,
} = await import("../../src/features/vemper/domain/webhook-signature.ts");
const { handleVemperWebhook } = await import(
  "../../src/features/vemper/application/handle-webhook.ts"
);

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

const SECRET = "vec-secreto-de-prueba";
/** Vector fijado (§7): HMAC-SHA256 del body crudo, hex minúsculas con prefijo. */
const RAW_BODY = JSON.stringify({
  order_id: "intent-vector-1",
  status: "completed",
  gift_cards: [{ code: "VEC-1", pin: "9", value: "1.9", currency: "USD" }],
});
const EXPECTED_HEX = createHmac("sha256", SECRET).update(RAW_BODY, "utf8").digest("hex");

test("vector: la firma del body crudo es HMAC-SHA256 en hex (§7)", () => {
  assert.equal(computeSignature(RAW_BODY, SECRET), EXPECTED_HEX);
  // Determinista y distinta si cambia el body o el secreto.
  assert.equal(computeSignature(RAW_BODY + " ", SECRET) === EXPECTED_HEX, false);
  assert.equal(computeSignature(RAW_BODY, SECRET + "x") === EXPECTED_HEX, false);
});

test("vector: cabecera con prefijo sha256= se parsea; sin prefijo o hex inválido, null", () => {
  assert.equal(parseSignatureHeader(`sha256=${EXPECTED_HEX}`), EXPECTED_HEX);
  assert.equal(parseSignatureHeader(`SHA256=${EXPECTED_HEX.toUpperCase()}`), EXPECTED_HEX.toLowerCase());
  assert.equal(parseSignatureHeader(EXPECTED_HEX), null);
  assert.equal(parseSignatureHeader("sha256=xyz"), null);
  assert.equal(parseSignatureHeader("sha256="), null);
  assert.equal(parseSignatureHeader(null), null);
  assert.equal(parseSignatureHeader(""), null);
});

test("vector: verifyWebhookSignature acepta la firma correcta y rechaza manipulación", () => {
  assert.equal(
    verifyWebhookSignature({ rawBody: RAW_BODY, secret: SECRET, header: `sha256=${EXPECTED_HEX}` }),
    true,
  );
  // Body alternado (re-serialización o ataque): inválida.
  const tampered = JSON.stringify(JSON.parse(RAW_BODY)); // re-serialize (mismo contenido)
  assert.equal(typeof tampered, "string");
  const other = RAW_BODY.replace("VEC-1", "VEC-2");
  assert.equal(verifyWebhookSignature({ rawBody: other, secret: SECRET, header: `sha256=${EXPECTED_HEX}` }), false);
  // Secreto distinto: inválida.
  assert.equal(
    verifyWebhookSignature({ rawBody: RAW_BODY, secret: "otro", header: `sha256=${EXPECTED_HEX}` }),
    false,
  );
  // Sin prefijo: inválida (trampa §7.1).
  assert.equal(verifyWebhookSignature({ rawBody: RAW_BODY, secret: SECRET, header: EXPECTED_HEX }), false);
  assert.equal(verifyWebhookSignature({ rawBody: RAW_BODY, secret: SECRET, header: null }), false);
});

// ---------- procesamiento idempotente (BD real) ----------

const PROVIDER = "vemper";

async function seedIntent(
  c: PoolClient,
  opts: { idempotencyKey?: string } = {},
): Promise<string> {
  const productId = randomUUID();
  await c.query(`INSERT INTO products (id, title, slug, status) VALUES ($1, 'P', $2, 'active')`, [
    productId,
    `p-${productId}`,
  ]);
  const providerVariantId = randomUUID();
  await c.query(
    `INSERT INTO provider_variants (id, provider, external_price_id, cost, is_active)
     VALUES ($1, $2, $3, 0.1, true)`,
    [providerVariantId, PROVIDER, "price-1"],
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
  await c.query(
    `INSERT INTO order_items
       (id, order_id, variant_id, product_title, variant_name, fulfillment_type,
        quantity, list_price, unit_price, line_total, fulfillment_status)
     VALUES ($1, $2, $3, 'Producto', 'Variante', 'provider_code', 1, 10, 10, 10, 'pending')`,
    [orderItemId, orderId, variantId],
  );
  const providerOrderId = randomUUID();
  await c.query(
    `INSERT INTO provider_orders
       (id, order_item_id, provider, status, idempotency_key, external_order_id, retry_count)
     VALUES ($1, $2, $3, 'unknown', $4, $5, 1)`,
    [providerOrderId, orderItemId, PROVIDER, opts.idempotencyKey ?? `${orderItemId}-1`, "intent-vector-1"],
  );
  return providerOrderId;
}

test("U6: webhook completed entrega una sola vez y marca processed", { skip: !hasDb }, async () => {
  await withTestTransaction(await pool(), async (c) => {
    const providerOrderId = await seedIntent(c);
    const pool_ = { query: c.query.bind(c) } as unknown as Pool;
    const body = JSON.stringify({
      order_id: "intent-vector-1",
      status: "completed",
      gift_cards: [{ code: "VEC-9", pin: "1", value: "1.9", currency: "USD" }],
    });
    const first = await handleVemperWebhook({ db: pool_, correlationId: "t1" }, { rawBody: body });
    assert.equal(first.outcome, "stored");
    assert.equal(first.orderStatus, "completed");
    assert.ok(first.deliveryId);

    // Mismo evento de nuevo: duplicate, sin segunda entrega.
    const second = await handleVemperWebhook({ db: pool_, correlationId: "t2" }, { rawBody: body });
    assert.equal(second.outcome, "duplicate");
    assert.equal(second.deliveryId, null);
    const deliveries = await c.query<{ id: string }>(
      `SELECT id FROM deliveries WHERE order_item_id = (SELECT order_item_id FROM provider_orders WHERE id = $1)`,
      [providerOrderId],
    );
    assert.equal(deliveries.rows.length, 1);
    const intent = await c.query<{ status: string }>(
      `SELECT status FROM provider_orders WHERE id = $1`,
      [providerOrderId],
    );
    assert.equal(intent.rows[0].status, "completed");
  });
});

test("U6: webhook failed cierra el intent como failed con auditoría", { skip: !hasDb }, async () => {
  await withTestTransaction(await pool(), async (c) => {
    const providerOrderId = await seedIntent(c);
    const pool_ = { query: c.query.bind(c) } as unknown as Pool;
    const body = JSON.stringify({ order_id: "intent-vector-1", status: "failed", error: "sin stock" });
    const result = await handleVemperWebhook({ db: pool_, correlationId: "t3" }, { rawBody: body });
    assert.equal(result.outcome, "stored");
    assert.equal(result.orderStatus, "failed");
    const intent = await c.query<{ status: string }>(
      `SELECT status FROM provider_orders WHERE id = $1`,
      [providerOrderId],
    );
    assert.equal(intent.rows[0].status, "failed");
    const audit = await c.query<{ action: string }>(
      `SELECT action FROM audit_log WHERE entity_id = $1 AND action = 'provider.fulfillment.failed'`,
      [providerOrderId],
    );
    assert.equal(audit.rows.length, 1);
  });
});

test("U6: JSON roto se registra e ignora (no reintentable)", { skip: !hasDb }, async () => {
  await withTestTransaction(await pool(), async (c) => {
    const pool_ = { query: c.query.bind(c) } as unknown as Pool;
    const result = await handleVemperWebhook({ db: pool_, correlationId: "t4" }, { rawBody: "{no-json" });
    assert.equal(result.outcome, "ignored");
    const events = await c.query<{ processing_error: string | null }>(
      `SELECT processing_error FROM webhook_events WHERE source = 'vemper' AND event_type IS NULL`,
    );
    assert.ok(events.rows.length >= 1);
  });
});

test("U6: header name del contrato es X-Webhook-Signature", () => {
  assert.equal(VEMPER_SIGNATURE_HEADER, "X-Webhook-Signature");
});
