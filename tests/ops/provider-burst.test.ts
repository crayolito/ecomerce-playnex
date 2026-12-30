/**
 * U24 — ráfaga y caída sobre BD real (AC-OPS46). Cola = Postgres, sin Redis ni
 * BullMQ: dos corridas de 50 drenan 100 intents sin pérdida ni duplicado, el
 * tope de ritmo recorta el lote efectivo, el breaker abierto manda UNA sonda
 * por corrida (no 50 llamadas) y la edad máxima pasa a `requires_action` sin
 * borrar. Cero llamadas reales a proveedores: el `WorkClient` es un fake.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import type { Pool } from "pg";
import {
  ensureSchemaOnce,
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
} from "../../scripts/pg-test-harness.mjs";
import { insertProviderIntent } from "../../src/features/entrega/data/provider-orders.ts";
import { hexzWork } from "../../src/features/vemper/ports/work-client.ts";
import { runProviderTick } from "../../src/features/vemper/infra/tick.ts";

const hasDb = isHappyPathAvailable();
const BURST = "ops_burst";
const BREAKER = "ops_burst_break";
const AGED = "ops_burst_age";
const PROVIDERS = [BURST, BREAKER, AGED];

type Calls = { created: string[]; probes: number };

let pool: Pool | null = null;
const created = {
  products: [] as string[],
  variants: [] as string[],
  providerVariants: [] as string[],
  users: [] as string[],
  orders: [] as string[],
  items: [] as string[],
};

/** Cliente Hexz fake: crea en memoria y deja el pedido en `pending` (unknown). */
function fakeClient(calls: Calls, probeOk = true) {
  return hexzWork(
    {
      createOrder: async (input: { idempotencyKey: string }) => {
        calls.created.push(input.idempotencyKey);
        return {
          ok: true as const,
          status: 201,
          body: { order: { id: `ext-${input.idempotencyKey}`, status: "pending" } },
        };
      },
      getOrder: async () => ({ ok: true as const, status: 200, body: {} }),
    },
    async () => {
      calls.probes += 1;
      return probeOk;
    },
  );
}

async function seedProvider(provider: string, account: {
  breakerThreshold?: number;
  maxPerMinute?: number | null;
  maxAgeMinutes?: number;
  consecutiveFailures?: number;
  probeAt?: string | null;
}): Promise<string> {
  assert.ok(pool);
  const providerVariantId = randomUUID();
  await pool.query(
    `INSERT INTO provider_variants (id, provider, external_price_id, cost, is_active)
     VALUES ($1, $2, $3, 1, true)`,
    [providerVariantId, provider, `price-${providerVariantId}`],
  );
  created.providerVariants.push(providerVariantId);
  const productId = randomUUID();
  await pool.query(`INSERT INTO products (id, title, slug, status) VALUES ($1, $2, $3, 'active')`, [
    productId,
    `B ${productId}`,
    `b-${productId}`,
  ]);
  created.products.push(productId);
  const variantId = randomUUID();
  await pool.query(
    `INSERT INTO product_variants
       (id, product_id, name, fulfillment_type, provider_variant_id, price_mode,
        list_price, cost_amount, cost_currency, is_enabled)
     VALUES ($1, $2, 'v', 'provider_code', $3, 'commission', 10, 1, 'USD', true)`,
    [variantId, productId, providerVariantId],
  );
  created.variants.push(variantId);

  await pool.query(
    `INSERT INTO provider_accounts
       (provider, display_name, enabled, balance_amount, low_balance_threshold,
        breaker_failure_threshold, breaker_consecutive_failures, breaker_probe_at,
        max_orders_per_minute, max_order_age_minutes)
     VALUES ($1, $2, true, 1000, 0, $3, $4, $5, $6, $7)`,
    [
      provider,
      provider,
      account.breakerThreshold ?? 1000,
      account.consecutiveFailures ?? 0,
      account.probeAt ?? null,
      account.maxPerMinute ?? null,
      account.maxAgeMinutes ?? 1440,
    ],
  );
  return variantId;
}

/** Un pedido pagado con `count` ítems y su intent reclamable (AC-OPS44). */
async function seedIntents(variantId: string, count: number): Promise<string[]> {
  assert.ok(pool);
  const userId = randomUUID();
  await pool.query(`INSERT INTO users (id, email, password_hash) VALUES ($1, $2, 'x')`, [
    userId,
    `burst-${userId}@test.local`,
  ]);
  created.users.push(userId);
  const orderId = randomUUID();
  await pool.query(
    `INSERT INTO orders
       (id, user_id, buyer_type, status, price_audience, fx_rate_to_bob, subtotal, total, paid_at)
     VALUES ($1, $2, 'customer', 'paid', 'client', 1, $3, $3, now())`,
    [orderId, userId, count * 10],
  );
  created.orders.push(orderId);

  const itemIds: string[] = [];
  for (let i = 0; i < count; i += 1) {
    const itemId = randomUUID();
    await pool.query(
      `INSERT INTO order_items
         (id, order_id, variant_id, product_title, variant_name, fulfillment_type,
          quantity, list_price, unit_price, line_total, fulfillment_status)
       VALUES ($1, $2, $3, 'Producto', 'Variante', 'provider_code', 1, 10, 10, 10, 'pending')`,
      [itemId, orderId, variantId],
    );
    itemIds.push(itemId);
    const inserted = await insertProviderIntent(pool, {
      orderItemId: itemId,
      variantId,
      idempotencyKey: `${itemId}-${i}`,
    });
    assert.equal(inserted, true);
  }
  created.items.push(...itemIds);
  return itemIds;
}

before(async () => {
  if (!hasDb) return;
  const url = resolveTestDatabaseUrl();
  assert.ok(url);
  ensureSchemaOnce(url);
  pool = await openHarnessPool(url);
});

after(async () => {
  if (pool) {
    if (created.items.length > 0) {
      await pool.query(`DELETE FROM provider_orders WHERE order_item_id = ANY($1::uuid[])`, [
        created.items,
      ]);
      await pool.query(
        `DELETE FROM audit_log WHERE entity_type = 'provider_order' AND entity_id = ANY($1::text[])`,
        [created.items],
      );
      await pool.query(`DELETE FROM order_items WHERE id = ANY($1::uuid[])`, [created.items]);
    }
    if (created.orders.length > 0) {
      await pool.query(`DELETE FROM orders WHERE id = ANY($1::uuid[])`, [created.orders]);
    }
    if (created.users.length > 0) {
      await pool.query(`DELETE FROM users WHERE id = ANY($1::uuid[])`, [created.users]);
    }
    if (created.variants.length > 0) {
      await pool.query(`DELETE FROM product_variants WHERE id = ANY($1::uuid[])`, [
        created.variants,
      ]);
    }
    if (created.providerVariants.length > 0) {
      await pool.query(`DELETE FROM provider_variants WHERE id = ANY($1::uuid[])`, [
        created.providerVariants,
      ]);
    }
    if (created.products.length > 0) {
      await pool.query(`DELETE FROM products WHERE id = ANY($1::uuid[])`, [created.products]);
    }
    await pool.query(`DELETE FROM provider_accounts WHERE provider = ANY($1::text[])`, [PROVIDERS]);
    await pool.end();
  }
});

test("AC-OPS46: 100 intents ⇒ dos corridas de 50 sin pérdida ni duplicado", { skip: !hasDb }, async () => {
  assert.ok(pool);
  const variantId = await seedProvider(BURST, {});
  const itemIds = await seedIntents(variantId, 100);
  const calls: Calls = { created: [], probes: 0 };
  const client = fakeClient(calls);

  const first = await runProviderTick({
    db: pool,
    provider: BURST,
    client,
    limit: 50,
    correlationId: "burst-1",
  });
  assert.equal(first.locked, true);
  assert.ok(first.retry);
  assert.equal(first.retry.claimed, 50);

  const second = await runProviderTick({
    db: pool,
    provider: BURST,
    client,
    limit: 50,
    correlationId: "burst-2",
  });
  assert.equal(second.locked, true);
  assert.ok(second.retry);
  assert.equal(second.retry.claimed, 50);

  // Sin duplicado: 100 llamadas y 100 idempotency keys distintas.
  assert.equal(calls.created.length, 100);
  assert.equal(new Set(calls.created).size, 100);

  // Sin pérdida: los 100 intents existen y ninguno quedó sin procesar.
  const rows = await pool.query<{ status: string; count: string }>(
    `SELECT status, count(*)::text AS count FROM provider_orders
     WHERE order_item_id = ANY($1::uuid[]) GROUP BY status`,
    [itemIds],
  );
  const byStatus = Object.fromEntries(rows.rows.map((row) => [row.status, Number(row.count)]));
  assert.equal(Object.values(byStatus).reduce((sum, n) => sum + n, 0), 100);
  assert.equal(byStatus.pending ?? 0, 0);
  assert.equal(byStatus.unknown ?? 0, 100);
});

test("AC-OPS46: max_orders_per_minute recorta el lote efectivo", { skip: !hasDb }, async () => {
  assert.ok(pool);
  await pool.query(`UPDATE provider_accounts SET max_orders_per_minute = 10 WHERE provider = $1`, [
    BURST,
  ]);
  // Vuelve a dejar los 100 reclamables para medir sólo el tope de ritmo.
  await pool.query(
    `UPDATE provider_orders SET status = 'pending', external_order_id = NULL, last_error = NULL, response_payload = NULL, next_retry_at = now() WHERE provider = $1`,
    [BURST],
  );
  const calls: Calls = { created: [], probes: 0 };
  const result = await runProviderTick({
    db: pool,
    provider: BURST,
    client: fakeClient(calls),
    limit: 50,
    correlationId: "burst-rate",
  });

  assert.equal(result.locked, true);
  assert.ok(result.retry);
  assert.equal(result.retry.claimed, 10);
  assert.equal(calls.created.length, 10);
  await pool.query(`UPDATE provider_accounts SET max_orders_per_minute = NULL WHERE provider = $1`, [
    BURST,
  ]);
});

test("AC-OPS46: breaker abierto ⇒ una sonda por corrida, no 50 llamadas", { skip: !hasDb }, async () => {
  assert.ok(pool);
  const variantId = await seedProvider(BREAKER, {
    breakerThreshold: 3,
    consecutiveFailures: 3,
    probeAt: new Date(Date.now() - 60_000).toISOString(),
  });
  await seedIntents(variantId, 50);
  const calls: Calls = { created: [], probes: 0 };

  const result = await runProviderTick({
    db: pool,
    provider: BREAKER,
    client: fakeClient(calls, false),
    limit: 50,
    correlationId: "burst-breaker",
  });

  assert.equal(result.locked, true);
  assert.equal(result.breaker, "probe_failed");
  assert.equal(result.retry, null);
  assert.equal(calls.probes, 1);
  assert.equal(calls.created.length, 0);

  const pending = await pool.query<{ count: string }>(
    `SELECT count(*)::text AS count FROM provider_orders WHERE provider = $1 AND status = 'pending'`,
    [BREAKER],
  );
  assert.equal(Number(pending.rows[0].count), 50);
});

test("AC-OPS46: edad máxima ⇒ requires_action sin borrar", { skip: !hasDb }, async () => {
  assert.ok(pool);
  const variantId = await seedProvider(AGED, { maxAgeMinutes: 1 });
  const itemIds = await seedIntents(variantId, 50);
  // El trigger `trg_provider_orders_updated_at` pisa cualquier backdate: la
  // edad se simula con el reloj inyectado del tick, no con `UPDATE`.
  const tenMinutesAhead = Date.now() + 10 * 60_000;
  const calls: Calls = { created: [], probes: 0 };

  const result = await runProviderTick({
    db: pool,
    provider: AGED,
    now: () => tenMinutesAhead,
    client: fakeClient(calls),
    limit: 50,
    correlationId: "burst-age",
  });

  assert.equal(result.locked, true);
  assert.equal(result.expired, 50);
  assert.equal(calls.created.length, 0);

  const rows = await pool.query<{ status: string }>(
    `SELECT status FROM provider_orders WHERE order_item_id = ANY($1::uuid[])`,
    [itemIds],
  );
  assert.equal(rows.rows.length, 50);
  for (const row of rows.rows) assert.equal(row.status, "requires_action");
});
