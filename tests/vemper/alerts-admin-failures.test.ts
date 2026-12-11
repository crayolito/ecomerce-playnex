/**
 * C9a (U7, tareas 7.2 y 7.6) — alertas deduplicadas con BD real.
 * 7.2: agotamiento de reintentos → `failed` con UNA alerta (no una por corrida).
 * 7.6: no hay N alertas por N corridas. `audit_log` es append-only: las
 * entidades de dedup usan uuids efímeros y no se limpian.
 * (La cola admin de 7.3 y su resolución por chat viven en el commit C9b.)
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
import { UNKNOWN_MAX_INTENTS } from "../../src/features/vemper/domain/reconcile-window.ts";
import {
  alertProviderFulfillmentFailed,
  alertProviderRequiresAction,
  ALERT_DEDUP_MINUTES,
} from "../../src/features/vemper/application/raise-alerts.ts";
import type { ProviderCall } from "../../src/features/vemper/domain/error-classification.ts";

const hasDb = isHappyPathAvailable();
const PROVIDER = `c9_${randomUUID().replace(/-/g, "").slice(0, 10)}`;
const timeout = (): ProviderCall<unknown> => ({
  ok: false,
  kind: "timeout",
  status: null,
  detail: null,
  retryAfterMs: null,
});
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

type Seed = {
  productId: string;
  providerVariantId: string;
  variantId: string;
  orderId: string;
  orderItemId: string;
  providerOrderId: string;
};

/** Cuenta de proveedor sana + orden pagada con intent `unknown` al borde del agotamiento. */
async function seedOrderWithIntent(c: PoolClient): Promise<Seed> {
  await c.query(
    `INSERT INTO provider_accounts
       (provider, display_name, enabled, cost_currency, balance_amount,
        low_balance_threshold, has_webhooks)
     VALUES ($1, 'Proveedor C9', true, 'USD', 100, 5, false)`,
    [PROVIDER],
  );
  const productId = randomUUID();
  await c.query(`INSERT INTO products (id, title, slug, status) VALUES ($1, $2, $3, 'active')`, [
    productId,
    `P ${productId}`,
    `p-${productId}`,
  ]);
  const providerVariantId = randomUUID();
  await c.query(
    `INSERT INTO provider_variants (id, provider, external_price_id, cost, is_active)
     VALUES ($1, $2, $3, 0.1, true)`,
    [providerVariantId, PROVIDER, `price-${providerVariantId}`],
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
    [orderId, `c9-${orderId}@test.local`],
  );
  const orderItemId = randomUUID();
  await c.query(
    `INSERT INTO order_items
       (id, order_id, variant_id, product_title, variant_name, fulfillment_type,
        quantity, list_price, unit_price, line_total, fulfillment_status)
     VALUES ($1, $2, $3, 'P', 'v', 'provider_code', 1, 10, 10, 10, 'pending')`,
    [orderItemId, orderId, variantId],
  );
  const providerOrderId = randomUUID();
  await c.query(
    `INSERT INTO provider_orders
       (id, order_item_id, provider, status, idempotency_key, retry_count, next_retry_at)
     VALUES ($1, $2, $3, 'unknown', $4, $5, now() - interval '1 minute')`,
    [providerOrderId, orderItemId, PROVIDER, `${orderItemId}-1`, UNKNOWN_MAX_INTENTS - 1],
  );
  return {
    productId,
    providerVariantId,
    variantId,
    orderId,
    orderItemId,
    providerOrderId,
  };
}

/** Limpieza FK-segura por ids explícitos (autocommit: el lote usa conexiones propias). */
async function cleanup(seed: Seed): Promise<void> {
  const c = await pool();
  await c.query(`DELETE FROM provider_orders WHERE order_item_id = $1::uuid`, [seed.orderItemId]);
  await c.query(`DELETE FROM order_items WHERE id = $1::uuid`, [seed.orderItemId]);
  await c.query(`DELETE FROM orders WHERE id = $1::uuid`, [seed.orderId]);
  await c.query(`DELETE FROM product_variants WHERE id = $1::uuid`, [seed.variantId]);
  await c.query(`DELETE FROM provider_variants WHERE id = $1::uuid`, [seed.providerVariantId]);
  await c.query(`DELETE FROM products WHERE id = $1::uuid`, [seed.productId]);
  await c.query(`DELETE FROM provider_accounts WHERE provider = $1`, [PROVIDER]);
}

async function alertCount(providerOrderId: string, action: string): Promise<number> {
  const r = await (await pool()).query<{ n: string }>(
    `SELECT count(*)::text AS n FROM audit_log
     WHERE action = $1 AND entity_type = 'provider_order' AND entity_id = $2`,
    [action, providerOrderId],
  );
  return Number(r.rows[0].n);
}

test("7.2 + 7.6: el agotamiento falla el encargo y dedupa la alerta (6 corridas → 1)", { skip: !hasDb }, async () => {
  const p = await pool();
  const setup = await p.connect();
  let seed: Seed | null = null;
  try {
    seed = await seedOrderWithIntent(setup);
  } finally {
    setup.release();
  }
  if (!seed) return assert.fail("seed vacío");
  try {
    // Ruta real: lote de reintento con cliente en timeout (reconcile/create → agotado).
    const { retryPendingOrders } = await import(
      "../../src/features/vemper/application/retry-pending-orders.ts"
    );
    const { vemperWork } = await import("../../src/features/vemper/ports/work-client.ts");
    const batch = await retryPendingOrders({
      db: p,
      pool: p,
      client: vemperWork({
        async createOrder() {
          return timeout();
        },
        async getOrder() {
          return timeout();
        },
      }),
      provider: PROVIDER,
      correlationId: "c9-drain",
      limit: 5,
    });
    assert.equal(batch.failed, 1, `el lote agota 1 encargo: ${JSON.stringify(batch)}`);

    const row = await p.query<{ status: string; retry_count: number; next_retry_at: string | null }>(
      `SELECT status, retry_count, next_retry_at FROM provider_orders WHERE id = $1::uuid`,
      [seed.providerOrderId],
    );
    assert.equal(row.rows[0].status, "failed");
    assert.ok(row.rows[0].next_retry_at === null, "un failed deja de sondearse");
    assert.equal(await alertCount(seed.providerOrderId, "provider.fulfillment.failed"), 1);

    // 7.6: repetir 6 veces no genera nuevas alertas.
    for (let i = 0; i < 6; i++) {
      await alertProviderFulfillmentFailed(await pool(), {
        providerOrderId: seed.providerOrderId,
        reason: "max_intents",
        retry: UNKNOWN_MAX_INTENTS,
      });
    }
    assert.equal(await alertCount(seed.providerOrderId, "provider.fulfillment.failed"), 1);
  } finally {
    await cleanup(seed);
  }
});

test("7.1/7.6: requires_action dedup y alerta única por transición", { skip: !hasDb }, async () => {
  // Entidad efímera (audit_log es append-only): uuid por corrida.
  const providerOrderId = randomUUID();
  for (let i = 0; i < 5; i++) {
    await alertProviderRequiresAction(await pool(), {
      providerOrderId,
      reason: "edad maxima superada",
    });
  }
  assert.equal(await alertCount(providerOrderId, "provider.order.requires_action"), 1);
});

test("ALERT_DEDUP_MINUTES acota la ventana de dedup (sanity del contrato)", () => {
  assert.ok(ALERT_DEDUP_MINUTES >= 30, "la ventana cubre al menos un ciclo de tick amplio");
});
