/**
 * Z3 — ejecución del intent contra `playnex_test` (gated sin DATABASE_URL_TEST).
 * Cubre AC-V15…V20/V39…V43 e INV-15: nunca crear una segunda línea; ventana con
 * reloj inyectable; ambiguo → `unknown`; dos workers → un solo efecto.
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
  createProviderOrder,
  type CreateProviderOrderResult,
} from "../../src/features/vemper/application/create-provider-order.ts";
import type {
  ZonaMovieClient,
  ZonaMovieCreateLineInput,
} from "../../src/features/vemper/ports/zonamovie-client.ts";
import { zonaMovieWork } from "../../src/features/vemper/ports/work-client";
import type { ProviderCall } from "../../src/features/vemper/domain/error-classification.ts";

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

const ok = (body: unknown): ProviderCall<unknown> => ({ ok: true, status: 200, body });
const failure = (
  kind: "business" | "rate_limited" | "transient" | "timeout" | "config",
  status: number | null = 500,
): ProviderCall<unknown> => ({ ok: false, kind, status, detail: null, retryAfterMs: null });

const PROVIDER = "zonamovie";
const WINDOW_SECONDS = 600;

type Seed = { orderItemId: string; providerOrderId: string; variantId: string };

async function seedIntent(
  c: PoolClient,
  opts: {
    balance?: string | null;
    threshold?: string | null;
    enabled?: boolean;
    retryCount?: number;
    /** Minutos hacia atrás para `updated_at` (último intento). */
    lastAttemptMinutesAgo?: number;
    externalPriceId?: string;
    windowSeconds?: number | null;
  } = {},
): Promise<Seed> {
  await c.query(`DELETE FROM provider_accounts WHERE provider = $1`, [PROVIDER]);
  await c.query(
    `INSERT INTO provider_accounts
       (provider, display_name, enabled, cost_currency, credits_usd_rate, balance_amount,
        low_balance_threshold, sync_interval_minutes, stale_after_intervals, has_webhooks,
        idempotency_window_seconds)
     VALUES ($1, 'ZonaMovie', $2, 'CREDITS', '0.01', $3, $4, 15, 3, false, $5)`,
    [
      PROVIDER,
      opts.enabled ?? true,
      opts.balance === undefined ? "100" : opts.balance,
      opts.threshold ?? null,
      opts.windowSeconds === undefined ? WINDOW_SECONDS : opts.windowSeconds,
    ],
  );

  const providerVariantId = randomUUID();
  await c.query(
    `INSERT INTO provider_variants (id, provider, external_price_id, cost, is_active)
     VALUES ($1, $2, $3, '0.1000', true)`,
    [providerVariantId, PROVIDER, opts.externalPriceId ?? "132"],
  );
  const productId = randomUUID();
  await c.query(`INSERT INTO products (id, title, slug, status) VALUES ($1, 'P', $2, 'active')`, [
    productId,
    `p-${productId}`,
  ]);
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
       (id, order_item_id, provider, status, idempotency_key, retry_count, updated_at)
     VALUES ($1, $2, $3, 'pending', $4, $5, now() - ($6::int * interval '1 minute'))`,
    [
      providerOrderId,
      orderItemId,
      PROVIDER,
      `${orderItemId}-1`,
      opts.retryCount ?? 0,
      opts.lastAttemptMinutesAgo ?? 0,
    ],
  );
  return { orderItemId, providerOrderId, variantId };
}

type FakeClient = Pick<ZonaMovieClient, "lines" | "line" | "createLine"> & {
  creates: ZonaMovieCreateLineInput[];
};

function fakeClient(input: {
  lines?: ProviderCall<unknown>[];
  line?: ProviderCall<unknown>;
  create?: ProviderCall<unknown> | ((request: ZonaMovieCreateLineInput) => ProviderCall<unknown>);
}): FakeClient {
  const creates: ZonaMovieCreateLineInput[] = [];
  let pages = 0;
  return {
    creates,
    lines: async () => {
      const response = input.lines?.[Math.min(pages, (input.lines?.length ?? 0) - 1)];
      pages += 1;
      return response ?? ok({ items: [], total: 0 });
    },
    line: async () => input.line ?? ok({ id: "line-1", is_active: true }),
    createLine: async (request) => {
      creates.push(request);
      if (typeof input.create === "function") return input.create(request);
      return input.create ?? ok({ id: "line-new", is_active: true, password: "s3cret" });
    },
  };
}

async function run(
  c: PoolClient,
  seed: Seed,
  client: FakeClient,
): Promise<CreateProviderOrderResult> {
  return createProviderOrder(
    { db: c, client: zonaMovieWork(client), provider: PROVIDER, correlationId: "test-create", now: () => Date.now() },
    { orderItemId: seed.orderItemId },
  );
}

async function intentRow(c: PoolClient, id: string) {
  const result = await c.query<{
    status: string;
    external_order_id: string | null;
    retry_count: number;
    next_retry_at: string | null;
    cost_total_usd: string | null;
    last_error: string | null;
    response_payload: Record<string, unknown> | null;
  }>(
    `SELECT status, external_order_id, retry_count, next_retry_at, cost_total_usd,
            last_error, response_payload
     FROM provider_orders WHERE id = $1`,
    [id],
  );
  return result.rows[0];
}

test("primer intento crea con la clave del intent y sella la línea", { skip: !hasDb }, async () => {
  await withTestTransaction(await pool(), async (c) => {
    const seed = await seedIntent(c);
    const client = fakeClient({});
    const result = await run(c, seed, client);

    assert.equal(result.outcome, "created");
    assert.equal(client.creates.length, 1);
    assert.equal(client.creates[0].notes, `playnex:${seed.orderItemId}`);
    assert.equal(client.creates[0].idempotencyKey, `${seed.orderItemId}-1`);
    assert.equal(client.creates[0].planId, 132);

    const row = await intentRow(c, seed.providerOrderId);
    assert.equal(row.status, "completed");
    assert.equal(row.external_order_id, "line-new");
    assert.equal(row.cost_total_usd, "0.1000");
    // El payload persistible NO guarda la contraseña (vive cifrada en deliveries).
    assert.equal(row.response_payload?.has_credentials, true);
    assert.equal(JSON.stringify(row.response_payload).includes("s3cret"), false);
  });
});

test("dentro de la ventana reintenta con clave derivada (nunca la vencida)", { skip: !hasDb }, async () => {
  await withTestTransaction(await pool(), async (c) => {
    const seed = await seedIntent(c, { retryCount: 1, lastAttemptMinutesAgo: 1 });
    const client = fakeClient({});
    await run(c, seed, client);
    assert.equal(client.creates.length, 1);
    // `httpIdempotencyKey`: fuera del caso "create" la clave lleva el intento.
    assert.ok(client.creates[0].idempotencyKey.startsWith(`${seed.orderItemId}-1@`));
  });
});

test("ventana vencida + línea existente: adopta y no crea", { skip: !hasDb }, async () => {
  await withTestTransaction(await pool(), async (c) => {
    const seed = await seedIntent(c, { retryCount: 1, lastAttemptMinutesAgo: 30 });
    const client = fakeClient({
      lines: [ok({ items: [{ id: "line-existing", notes: `playnex:${seed.orderItemId}`, is_active: true }] })],
      line: ok({ id: "line-existing", is_active: true, password: "x" }),
    });
    const result = await run(c, seed, client);
    assert.equal(result.outcome, "reconciled");
    assert.equal(client.creates.length, 0);
    const row = await intentRow(c, seed.providerOrderId);
    assert.equal(row.status, "completed");
    assert.equal(row.external_order_id, "line-existing");
  });
});

test("ventana vencida + scan inconcluso: unknown, nunca crear", { skip: !hasDb }, async () => {
  await withTestTransaction(await pool(), async (c) => {
    const seed = await seedIntent(c, { retryCount: 1, lastAttemptMinutesAgo: 30 });
    const client = fakeClient({ lines: [failure("transient")] });
    const result = await run(c, seed, client);
    assert.equal(result.outcome, "unknown");
    assert.equal(client.creates.length, 0);
    const row = await intentRow(c, seed.providerOrderId);
    assert.equal(row.status, "unknown");
    assert.equal(row.retry_count, 2);
    assert.ok(row.next_retry_at !== null);
  });
});

test("ventana vencida + scan completo sin la línea: crea", { skip: !hasDb }, async () => {
  await withTestTransaction(await pool(), async (c) => {
    const seed = await seedIntent(c, { retryCount: 1, lastAttemptMinutesAgo: 30 });
    const client = fakeClient({ lines: [ok({ items: [{ id: "otra", notes: "playnex:otro" }], total: 1 })] });
    const result = await run(c, seed, client);
    assert.equal(result.outcome, "created");
    assert.equal(client.creates.length, 1);
  });
});

test("400 de negocio: failed, sin reintento y con auditoría", { skip: !hasDb }, async () => {
  await withTestTransaction(await pool(), async (c) => {
    const seed = await seedIntent(c);
    const result = await run(c, seed, fakeClient({ create: failure("business", 400) }));
    assert.equal(result.outcome, "failed");
    const row = await intentRow(c, seed.providerOrderId);
    assert.equal(row.status, "failed");
    assert.equal(row.next_retry_at, null);
    const audit = await c.query(
      `SELECT 1 FROM audit_log
       WHERE action = 'provider.fulfillment.failed' AND entity_id = $1`,
      [seed.providerOrderId],
    );
    assert.equal(audit.rowCount, 1);
  });
});

test("timeout: unknown con backoff (no es failed)", { skip: !hasDb }, async () => {
  await withTestTransaction(await pool(), async (c) => {
    const seed = await seedIntent(c);
    const result = await run(c, seed, fakeClient({ create: failure("timeout", null) }));
    assert.equal(result.outcome, "unknown");
    const row = await intentRow(c, seed.providerOrderId);
    assert.equal(row.status, "unknown");
    assert.ok(row.next_retry_at !== null);
  });
});

test("saldo bajo o desconocido: no llama al proveedor", { skip: !hasDb }, async () => {
  await withTestTransaction(await pool(), async (c) => {
    const seed = await seedIntent(c, { balance: null });
    const client = fakeClient({});
    const result = await run(c, seed, client);
    assert.equal(result.outcome, "deferred");
    assert.equal(client.creates.length, 0);
    const row = await intentRow(c, seed.providerOrderId);
    assert.equal(row.status, "pending");
    assert.ok(row.next_retry_at !== null);
  });
});

test("dos workers sobre el mismo intent: un solo POST", { skip: !hasDb }, async () => {
  await withTestTransaction(await pool(), async (c) => {
    const seed = await seedIntent(c);
    const client = fakeClient({});
    const first = await run(c, seed, client);
    const second = await run(c, seed, client);
    assert.equal(first.outcome, "created");
    assert.equal(second.outcome, "skipped");
    assert.equal(client.creates.length, 1);
  });
});

test("vínculo sin plan externo válido: failed sin llamada", { skip: !hasDb }, async () => {
  await withTestTransaction(await pool(), async (c) => {
    const seed = await seedIntent(c, { externalPriceId: "abc" });
    const client = fakeClient({});
    const result = await run(c, seed, client);
    assert.equal(result.outcome, "failed");
    assert.equal(client.creates.length, 0);
  });
});
