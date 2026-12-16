/**
 * S6 — snapshot compartido de `GET /lines` en un lote de reconciliación.
 * Pruebas puras del scanner (páginas, tope, TTL, error memoizado, aislamiento)
 * + integración con `retryPendingOrders`/`createProviderOrder` sobre la BD local.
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
  withTestTransaction,
} from "../../scripts/pg-test-harness.mjs";
import {
  createReconcileScanner,
  RECONCILE_SNAPSHOT_TTL_MS,
} from "../../src/features/vemper/application/reconcile-scan-cache.ts";
import { RECONCILE_MAX_PAGES } from "../../src/features/vemper/domain/reconcile-window.ts";
import { createProviderOrder } from "../../src/features/vemper/application/create-provider-order.ts";
import { retryPendingOrders } from "../../src/features/vemper/application/retry-pending-orders.ts";
import { zonaMovieWork } from "../../src/features/vemper/ports/work-client.ts";
import type {
  ZonaMovieClient,
  ZonaMovieCreateLineInput,
} from "../../src/features/vemper/ports/zonamovie-client.ts";
import type { ProviderCall } from "../../src/features/vemper/domain/error-classification.ts";

const ok = (body: unknown): ProviderCall<unknown> => ({ ok: true, status: 200, body });
const failure = (
  kind: "business" | "rate_limited" | "transient" | "timeout" | "config",
  status: number | null = 500,
): ProviderCall<unknown> => ({ ok: false, kind, status, detail: null, retryAfterMs: null });

const PROVIDER = "zonamovie";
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

function fullPage(page: number, extra: { id: string; notes: string } | null = null): unknown[] {
  return Array.from({ length: 200 }, (_, index) => {
    if (index === 0 && extra) return extra;
    return { id: `l-${page}-${index}`, notes: `other-${page}-${index}` };
  });
}

test("S6: found en página k corta ahí; otro ref extiende hasta el tope sin repetir páginas", async () => {
  const requests: Array<{ page: number; perPage: number }> = [];
  const target = "playnex:item-target";
  const client: Pick<ZonaMovieClient, "lines"> = {
    async lines(query = {}) {
      const page = query.page ?? 1;
      requests.push({ page, perPage: query.perPage ?? 0 });
      const extra = page === 3 ? { id: "line-found", notes: target } : null;
      return ok({ items: fullPage(page, extra), total: 5000 });
    },
  };
  const scanner = createReconcileScanner(client, { now: () => 1_000 });

  const found = await scanner.scan(target);
  assert.equal(found.kind, "found");
  if (found.kind === "found") assert.equal(found.line.id, "line-found");
  assert.deepEqual(
    requests.map((r) => r.page),
    [1, 2, 3],
    "el ref encontrado en página 3 no pide páginas mayores",
  );

  const capped = await scanner.scan("playnex:missing");
  assert.equal(capped.kind, "inconclusive");
  assert.equal(requests.length, RECONCILE_MAX_PAGES);
  assert.deepEqual(
    requests.map((r) => r.page),
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
  );
  assert.ok(requests.every((r) => r.perPage === 200));

  const again = await scanner.scan("playnex:missing-2");
  assert.equal(again.kind, "inconclusive");
  assert.equal(requests.length, RECONCILE_MAX_PAGES, "el snapshot truncado no vuelve a pedir páginas");
});

test("S6: absent solo con scan completo y queda memoizado en el snapshot", async () => {
  const pages: number[] = [];
  const client: Pick<ZonaMovieClient, "lines"> = {
    async lines(query = {}) {
      const page = query.page ?? 1;
      pages.push(page);
      return ok({ items: fullPage(page), total: 1200 });
    },
  };
  const scanner = createReconcileScanner(client, { now: () => 1_000 });
  assert.equal((await scanner.scan("playnex:absent-1")).kind, "absent");
  assert.deepEqual(pages, [1, 2, 3, 4, 5, 6]);
  assert.equal((await scanner.scan("playnex:absent-2")).kind, "absent");
  assert.equal(pages.length, 6);
});

test("S6: fallo HTTP memoizado devuelve inconclusive sin reintentar ni crear", async () => {
  const calls: number[] = [];
  let creates = 0;
  const client: Pick<ZonaMovieClient, "lines" | "createLine"> = {
    async lines(query = {}) {
      const page = query.page ?? 1;
      calls.push(page);
      if (page === 1) return ok({ items: fullPage(1), total: 5000 });
      return failure("transient", 503);
    },
    async createLine() {
      creates += 1;
      return ok({ id: "never", is_active: true, password: "p" });
    },
  };
  const scanner = createReconcileScanner(client, { now: () => 1_000 });
  const first = await scanner.scan("playnex:any");
  assert.equal(first.kind, "inconclusive");
  if (first.kind === "inconclusive") assert.equal(first.reason, "GET /lines transient");
  assert.deepEqual(calls, [1, 2]);
  const second = await scanner.scan("playnex:any-2");
  assert.equal(second.kind, "inconclusive");
  assert.deepEqual(calls, [1, 2], "un fallo memoizado no dispara una tormenta de reintentos");
  assert.equal(creates, 0);
});

test("S6: TTL vencido crea snapshot nuevo desde página 1; scanners no comparten estado", async () => {
  let now = 1_000;
  const pages: number[] = [];
  const client: Pick<ZonaMovieClient, "lines"> = {
    async lines(query = {}) {
      const page = query.page ?? 1;
      pages.push(page);
      return ok({ items: [{ id: "l-1", notes: "other" }], total: 1 });
    },
  };
  assert.equal(RECONCILE_SNAPSHOT_TTL_MS, 120_000);
  const scannerA = createReconcileScanner(client, { now: () => now, ttlMs: 100 });
  const scannerB = createReconcileScanner(client, { now: () => now, ttlMs: 100 });

  assert.equal((await scannerA.scan("playnex:missing")).kind, "absent");
  assert.deepEqual(pages, [1]);
  now += 99;
  assert.equal((await scannerA.scan("playnex:missing")).kind, "absent");
  assert.deepEqual(pages, [1], "dentro del TTL se reutiliza el snapshot");
  now += 1;
  assert.equal((await scannerA.scan("playnex:missing")).kind, "absent");
  assert.deepEqual(pages, [1, 1], "TTL vencido ⇒ página 1 de un snapshot nuevo");

  assert.equal((await scannerB.scan("playnex:missing")).kind, "absent");
  assert.deepEqual(pages, [1, 1, 1], "cada scanner mantiene su propio estado");
});

type Seed = { orderItemId: string; providerOrderId: string };

async function seedAccount(c: PoolClient): Promise<void> {
  await c.query("DELETE FROM provider_orders WHERE provider = $1", [PROVIDER]);
  await c.query("DELETE FROM provider_accounts WHERE provider = $1", [PROVIDER]);
  await c.query(
    `INSERT INTO provider_accounts
       (provider, display_name, enabled, cost_currency, credits_usd_rate, balance_amount,
        low_balance_threshold, sync_interval_minutes, stale_after_intervals, has_webhooks,
        idempotency_window_seconds)
     VALUES ($1, 'ZonaMovie', true, 'CREDITS', '0.01', '100', NULL, 30, 3, false, 1)`,
    [PROVIDER],
  );
}

async function seedIntent(c: PoolClient, planId: number): Promise<Seed> {
  const productId = randomUUID();
  await c.query(`INSERT INTO products (id, title, slug, status) VALUES ($1, $3, $2, 'active')`, [
    productId,
    `p-${productId}`,
    `P ${productId}`,
  ]);
  const providerVariantId = randomUUID();
  await c.query(
    `INSERT INTO provider_variants (id, provider, external_price_id, cost, is_active)
     VALUES ($1, $2, $3, '0.1000', true)`,
    [providerVariantId, PROVIDER, String(planId)],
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
       (id, order_item_id, provider, status, idempotency_key, retry_count,
        next_retry_at, updated_at)
     VALUES ($1, $2, $3, 'pending', $4, 1, now() - interval '1 minute', now() - interval '30 minutes')`,
    [providerOrderId, orderItemId, PROVIDER, `${orderItemId}-1`],
  );
  return { orderItemId, providerOrderId };
}

test("S6: lote de 50 intents comparte 10 listados y pide detalle solo del encontrado", { skip: !hasDb }, async () => {
  await withTestTransaction(await pool(), async (c) => {
    await seedAccount(c);
    const seeds: Seed[] = [];
    for (let i = 0; i < 50; i++) seeds.push(await seedIntent(c, 1000 + i));
    const target = seeds[17];

    const listPages: number[] = [];
    const details: Array<{ id: string; credentials: boolean | undefined }> = [];
    const creates: ZonaMovieCreateLineInput[] = [];
    const fake: Pick<ZonaMovieClient, "lines" | "line" | "createLine"> = {
      async lines(query = {}) {
        const page = query.page ?? 1;
        listPages.push(page);
        const extra =
          page === 3 ? { id: "line-found", notes: `playnex:${target.orderItemId}` } : null;
        return ok({ items: fullPage(page, extra), total: 5000 });
      },
      async line(id, options) {
        details.push({ id, credentials: options?.credentials });
        return ok({ id, is_active: true, username: "u", password: "p", host: "h" });
      },
      async createLine(input) {
        creates.push(input);
        return ok({ id: "unexpected", is_active: true, password: "p" });
      },
    };

    const now = Date.now();
    const batch = await retryPendingOrders({
      db: c,
      client: zonaMovieWork(fake),
      provider: PROVIDER,
      correlationId: "test-s6-batch",
      now: () => now,
      limit: 50,
    });

    assert.equal(batch.claimed, 50);
    assert.equal(batch.reconciled, 1);
    assert.equal(batch.unknown, 49);
    assert.equal(batch.created, 0);
    assert.equal(batch.failed, 0);
    assert.equal(batch.deferred, 0);
    assert.equal(batch.skipped, 0);
    assert.deepEqual(listPages, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    assert.ok(listPages.length <= RECONCILE_MAX_PAGES);
    assert.deepEqual(details, [{ id: "line-found", credentials: false }]);
    assert.equal(creates.length, 0);

    const completed = await c.query<{ status: string; external_order_id: string | null }>(
      `SELECT status, external_order_id FROM provider_orders WHERE id = $1`,
      [target.providerOrderId],
    );
    assert.equal(completed.rows[0]?.status, "completed");
    assert.equal(completed.rows[0]?.external_order_id, "line-found");
  });
});

test("S6: create online suelto mantiene su scan propio sin compartir snapshot", { skip: !hasDb }, async () => {
  await withTestTransaction(await pool(), async (c) => {
    await seedAccount(c);
    const first = await seedIntent(c, 2001);
    const second = await seedIntent(c, 2002);
    const listPages: number[] = [];
    const creates: ZonaMovieCreateLineInput[] = [];
    const fake: Pick<ZonaMovieClient, "lines" | "line" | "createLine"> = {
      async lines(query = {}) {
        const page = query.page ?? 1;
        listPages.push(page);
        return ok({ items: [{ id: "otra", notes: "playnex:otro" }], total: 1 });
      },
      async line(id) {
        return ok({ id, is_active: true });
      },
      async createLine(input) {
        creates.push(input);
        return ok({ id: `line-${creates.length}`, is_active: true, password: "p" });
      },
    };
    const client = zonaMovieWork(fake);
    const now = Date.now();
    const deps = {
      db: c,
      client,
      provider: PROVIDER,
      correlationId: "test-s6-online",
      now: () => now,
    };
    const r1 = await createProviderOrder(deps, { orderItemId: first.orderItemId });
    const r2 = await createProviderOrder(deps, { orderItemId: second.orderItemId });

    assert.equal(r1.outcome, "created");
    assert.equal(r2.outcome, "created");
    assert.deepEqual(listPages, [1, 1], "cada llamada online hace su propio scan");
    assert.equal(creates.length, 2);
  });
});
