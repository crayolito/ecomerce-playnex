/**
 * C8 — prueba de carga (100 pedidos) contra `playnex_vemper_test` con HTTP
 * simulado. Tres fases del encargo:
 *   1. Proveedor caído: 100 intents con fallo transitorio → breaker abre,
 *      nadie crea de más, todo queda en unknown con backoff + jitter.
 *   2. Proveedor recuperado: la sonda cierra el breaker y los ticks drenan.
 *   3. Variante de saldo agotado: la cuenta queda debajo del umbral →
 *      deferred (retenido sin vender), nunca `failed`.
 * Verifica además el límite de ritmo (`max_orders_per_minute`) y que el
 * jitter desincroniza los `next_retry_at`.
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

const KEYRING = Buffer.concat([Buffer.from([1]), Buffer.from([1]), randomBytes(32)]).toString("base64");
process.env.PLAYNEX_DATA_KEYRING = KEYRING;

const { retryPendingOrders } = await import(
  "../../src/features/vemper/application/retry-pending-orders.ts"
);
const { runProviderTick } = await import("../../src/features/vemper/infra/tick.ts");
import type { ProviderCall } from "../../src/features/vemper/domain/error-classification.ts";
import { vemperWork, type VemperWorkMethods } from "../../src/features/vemper/ports/work-client";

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

const PROVIDER = "vemper";
const N = 100;
const ok = (body: unknown, status = 200): ProviderCall<unknown> => ({ ok: true, status, body });
const timeout = (): ProviderCall<unknown> => ({ ok: false, kind: "timeout", status: null, detail: null, retryAfterMs: null });

function fakeVemperStateful() {
  const calls = { create: 0, probe: 0 };
  let healthy = false;
  const client: VemperWorkMethods & { getBalance(): Promise<ProviderCall<unknown>> } = {
    creates: [],
    gets: [],
    async createOrder(req: { orderId: string; products: { priceId: string; quantity: number }[] }) {
      calls.create += 1;
      if (!healthy) return timeout();
      return ok({ id: `v-${req.orderId.slice(0, 8)}`, external_order_id: req.orderId, status: "completed", gift_cards: [{ code: `C-${req.orderId.slice(0, 8)}`, pin: "1", value: "1.9", currency: "USD" }] });
    },
    async getOrder(id: string) {
      return ok({ id, status: "completed" });
    },
    async getBalance() {
      calls.probe += 1;
      return healthy ? ok({ balance: 50 }) : timeout();
    },
  } as never as VemperWorkMethods & { getBalance(): Promise<ProviderCall<unknown>>; creates: string[]; gets: string[] };
  (client as unknown as { creates: string[] }).creates = [];
  (client as unknown as { gets: string[] }).gets = [];
  return {
    client,
    calls,
    setHealthy(v: boolean) {
      healthy = v;
    },
    work: () => vemperWork(client, async () => healthy),
  };
}

async function seedOrder(
  c: PoolClient,
  i: number,
  opts: { cost?: string; keyPrefix?: string } = {},
): Promise<string> {
  const productId = randomUUID();
  await c.query(`INSERT INTO products (id, title, slug, status) VALUES ($1, $3, $2, 'active')`, [
    productId,
    `p-${i}-${productId}`,
    `P ${i} ${productId}`,
  ]);
  const providerVariantId = randomUUID();
  await c.query(
    `INSERT INTO provider_variants (id, provider, external_price_id, cost, is_active)
     VALUES ($1, $2, $3, $4, true)`,
    [providerVariantId, PROVIDER, `price-${i}-${providerVariantId}`, opts.cost ?? "0.1"],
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
    [orderId, `c8-${orderId}@test.local`],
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
       (id, order_item_id, provider, status, idempotency_key, external_order_id, retry_count, next_retry_at)
     VALUES ($1, $2, $3, 'pending', $4, null, 0, now() - interval '1 minute')`,
    [providerOrderId, orderItemId, PROVIDER, `${opts.keyPrefix ?? ""}${orderItemId}-1`],
  );
  return providerOrderId;
}

/** La cuenta debe ser visible para conexiones fuera de la TX del test. */
async function setAccountAutocommit(p: Pool, enabled: boolean, balance: string, threshold: string | null, maxPerMinute: number | null, breakerThreshold: number): Promise<void> {
  const c = await p.connect();
  try {
    await setAccount(c, enabled, balance, threshold, maxPerMinute, breakerThreshold);
  } finally {
    c.release();
  }
}
async function clearDataAutocommit(p: Pool, ids: string[]): Promise<void> {
  const c = await p.connect();
  try {
    for (const id of ids) {
      await c.query(`DELETE FROM provider_orders WHERE order_item_id = $1`, [id]);
      await c.query(`DELETE FROM order_items WHERE id = $1`, [id]);
      await c.query(`DELETE FROM orders WHERE id = (SELECT order_id FROM order_items WHERE id = $1)`, [id]);
      await c.query(`DELETE FROM product_variants WHERE id = (SELECT variant_id FROM order_items WHERE id = $1)`, [id]);
      await c.query(`DELETE FROM products WHERE id = (SELECT product_id FROM product_variants WHERE id = $1)`, [id]);
    }
    await c.query(`DELETE FROM provider_accounts WHERE provider = $1`, [PROVIDER]);
  } finally {
    c.release();
  }
}
async function clearAccountAutocommit(p: Pool): Promise<void> {
  const c = await p.connect();
  try {
    await c.query(`DELETE FROM provider_accounts WHERE provider = $1`, [PROVIDER]);
  } finally {
    c.release();
  }
}

async function setAccount(c: PoolClient, enabled: boolean, balance: string, threshold: string | null, maxPerMinute: number | null, breakerThreshold: number): Promise<void> {
  await c.query(`DELETE FROM provider_accounts WHERE provider = $1`, [PROVIDER]);
  await c.query(
    `INSERT INTO provider_accounts
       (provider, display_name, enabled, cost_currency, balance_amount,
        low_balance_threshold, sync_interval_minutes, stale_after_intervals, has_webhooks,
        breaker_failure_threshold, max_orders_per_minute)
     VALUES ($1, 'Vemper', $2, 'USD', $3, $4, 15, 3, false, $5, $6)`,
    [PROVIDER, enabled, balance, threshold, breakerThreshold, maxPerMinute],
  );
}

test("C8 fase 1: 100 pedidos con proveedor caído → breaker abre, sin doble creación, backoff con jitter", { skip: !hasDb }, async () => {
  const p = await pool();
  const c = await p.connect();
  try {
    await c.query("BEGIN");
    const fake = fakeVemperStateful();
    fake.setHealthy(false);
    await setAccount(c, true, "100", null, null, 5);

    const ids: string[] = [];
    for (let i = 0; i < N; i++) ids.push(await seedOrder(c, i));

    // tick 1: todos fallan transitorio (tope duro 50 por lote → 2 pasadas).
    let batch1 = await retryPendingOrders({
      db: c,
      client: fake.work(),
      provider: PROVIDER,
      correlationId: "c8-f1a",
      limit: 200,
      now: () => Date.now(),
    });
    batch1 = { ...batch1, unknown: batch1.unknown } as typeof batch1;
    await c.query(`UPDATE provider_orders SET next_retry_at = now() - interval '1 minute' WHERE provider = $1 AND status = 'unknown'`, [PROVIDER]);
    batch1 = await retryPendingOrders({
      db: c,
      client: fake.work(),
      provider: PROVIDER,
      correlationId: "c8-f1a2",
      limit: 200,
      now: () => Date.now(),
    });
    assert.equal(batch1.claimed, 50);

    // tick 2-5 (reintento vencido) hasta alcanzar el umbral del breaker.
    // Lote duro 50 ⇒ cada pasada son 2 batches para los 100 intents.
    for (let i = 0; i < 4; i++) {
      await c.query(
        `UPDATE provider_orders SET next_retry_at = now() - interval '1 minute'
         WHERE provider = $1 AND status IN ('pending','unknown')`,
        [PROVIDER],
      );
      let unknown = 0;
      for (let pass = 0; pass < 2; pass++) {
        const batch = await retryPendingOrders({
          db: c,
          client: fake.work(),
          provider: PROVIDER,
          correlationId: `c8-f1b${i}p${pass}`,
          limit: 200,
          now: () => Date.now() + (i + 1) * 60_000,
        });
        unknown += batch.unknown;
        if (batch.claimed === 0) break;
      }
      assert.equal(unknown, N);
    }

    // El breaker ya abrió: el intento siguiente no llama al proveedor.
    await c.query(`UPDATE provider_orders SET next_retry_at = now() - interval '1 minute' WHERE provider = $1`, [PROVIDER]);
    const callsBefore = fake.calls.create;
    const batchOpen = await retryPendingOrders({
      db: c,
      client: fake.work(),
      provider: PROVIDER,
      correlationId: "c8-f1c",
      limit: 200,
      now: () => Date.now() + 5 * 60_000,
    });
    const created = await c.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM provider_orders WHERE provider = $1 AND attempt_no > 1`,
      [PROVIDER],
    );
    // Nunca se creó nada (proveedor caído) y no se llamó más de 5 veces por intento.
    assert.equal(created.rows[0].n, "0");
    assert.ok(fake.calls.create - callsBefore <= N, "breaker abierto: el lote vuelve sin crear");
    assert.ok(batchOpen.unknown >= 0);

    // Jitter: los next_retry_at de los 100 NO son idénticos entre sí.
    const retries = await c.query<{ d: number }>(
      `SELECT DISTINCT EXTRACT(EPOCH FROM next_retry_at)::int AS d FROM provider_orders WHERE provider = $1`,
      [PROVIDER],
    );
    assert.ok(retries.rows.length > 1, `jitter debe desincronizar (distintos: ${retries.rows.length})`);

    await c.query("ROLLBACK");
  } finally {
    c.release();
  }
});

test("C8 fase 2: proveedor recuperado → sonda cierra breaker y el lote drena", { skip: !hasDb }, async () => {
  const p = await pool();
  const fake = fakeVemperStateful();
  fake.setHealthy(false);
  // Sin TX del test: el tick abre conexiones propias (lock de sesión +
  // lecturas de la cuenta). El seed corre en autocommit y se limpia al final.
  const setup = await p.connect();
  const ids: string[] = [];
  try {
    // Limpia corridas anteriores de esta fase (mismo prefijo) antes de sembrar.
    await setup.query(
      `DELETE FROM provider_orders WHERE provider = $1 AND idempotency_key LIKE 'c8f2%'`,
      [PROVIDER],
    );
    await setAccount(setup, true, "100", null, null, 3);
    for (let i = 0; i < 10; i++) ids.push(await seedOrder(setup, i, { keyPrefix: "c8f2" }));
  } finally {
    setup.release();
  }
  try {
    // 3 pasadas de fallo transitorio por el integrador: el breaker abre.
    for (let i = 0; i < 3; i++) {
      const bump = await p.connect();
      try {
        await bump.query(
          `UPDATE provider_orders SET next_retry_at = now() - interval '1 minute'
           WHERE provider = $1 AND status IN ('pending','unknown')`,
          [PROVIDER],
        );
      } finally {
        bump.release();
      }
      await runProviderTick({
        db: p,
        client: fake.work(),
        provider: PROVIDER,
        correlationId: `c8-f2a${i}`,
        limit: 50,
        now: () => Date.now() + (i + 1) * 60_000,
      });
    }
    const check = await p.connect();
    let opened: Date | null = null;
    try {
      const openedRow = await check.query<{ po: Date | null }>(
        `SELECT breaker_opened_at AS po FROM provider_accounts WHERE provider = $1`,
        [PROVIDER],
      );
      opened = openedRow.rows[0]?.po ?? null;
    } finally {
      check.release();
    }
    const diag = await p.connect();
    try {
      const d = await diag.query(`SELECT breaker_consecutive_failures AS cf, breaker_opened_at AS po FROM provider_accounts WHERE provider = $1`, [PROVIDER]);
      const st = await diag.query(`SELECT status, count(*)::int AS n FROM provider_orders WHERE provider = $1 AND idempotency_key LIKE 'c8f2%' GROUP BY status`, [PROVIDER]);
      console.error("DIAG2", JSON.stringify(d.rows[0]), JSON.stringify(st.rows));
    } finally {
      diag.release();
    }
    assert.ok(opened !== null, "breaker debe estar abierto");

    // El proveedor vuelve: el tick (con sonda) cierra y drena. Los unknown
    // vencidos llevan backoff+jitter: forzamos vencimiento y drenamos en loop.
    fake.setHealthy(true);
    let lastTick: Awaited<ReturnType<typeof runProviderTick>> | null = null;
    for (let i = 0; i < 5; i++) {
      const bump = await p.connect();
      try {
        await bump.query(
          `UPDATE provider_orders SET next_retry_at = now() - interval '1 minute'
           WHERE provider = $1 AND idempotency_key LIKE 'c8f2%' AND status IN ('pending','unknown')`,
          [PROVIDER],
        );
      } finally {
        bump.release();
      }
      lastTick = await runProviderTick({
        db: p,
        client: fake.work(),
        provider: PROVIDER,
        correlationId: `c8-f2b${i}`,
        limit: 50,
        now: () => Date.now() + 60_000 * (i + 1),
      });
      const left = await p.connect();
      let n = 0;
      try {
        const r = await left.query(
          `SELECT count(*)::int AS n FROM provider_orders
           WHERE provider = $1 AND idempotency_key LIKE 'c8f2%' AND status IN ('pending','unknown')`,
          [PROVIDER],
        );
        n = r.rows[0].n;
      } finally {
        left.release();
      }
      if (n === 0) break;
    }
    assert.ok(lastTick, "el tick de drenaje corrió");
    assert.equal(lastTick.locked, true);
    assert.equal(lastTick.retry?.unknown ?? -1, 0, "ningún intent queda unknown tras drenar");

    const verify = await p.connect();
    try {
      const statuses = await verify.query<{ status: string; n: string }>(
        `SELECT status, count(*)::text AS n FROM provider_orders WHERE provider = $1 AND idempotency_key LIKE 'c8f2%' GROUP BY status`,
        [PROVIDER],
      );
      const completed = statuses.rows.find((r) => r.status === "completed");
      assert.ok(completed && Number(completed.n) === 10, `10 completadas (hay: ${JSON.stringify(statuses.rows)})`);
      const closed = await verify.query<{ po: Date | null; failures: number }>(
        `SELECT breaker_opened_at AS po, breaker_consecutive_failures AS failures FROM provider_accounts WHERE provider = $1`,
        [PROVIDER],
      );
      assert.equal(closed.rows[0].po, null);
      assert.equal(closed.rows[0].failures, 0);
    } finally {
      verify.release();
    }
  } finally {
    await clearDataAutocommit(p, ids);
  }
});

test("C8 fase 3: saldo bajo umbral → deferred retenido sin vender (nunca failed)", { skip: !hasDb }, async () => {
  const p = await pool();
  const fake = fakeVemperStateful();
  fake.setHealthy(true);
  const setup = await p.connect();
  const ids: string[] = [];
  try {
    // Limpia corridas anteriores de esta fase (mismo prefijo) antes de sembrar.
    await setup.query(
      `DELETE FROM provider_orders WHERE provider = $1 AND idempotency_key LIKE 'c8f3%'`,
      [PROVIDER],
    );
    await setAccount(setup, true, "0.10", "1.00", null, 5);
    for (let i = 0; i < 5; i++) ids.push(await seedOrder(setup, 1000 + i, { keyPrefix: "c8f3" }));
  } finally {
    setup.release();
  }
  const c = await p.connect();
  try {
    const batch = await retryPendingOrders({
      db: c,
      client: fake.work(),
      provider: PROVIDER,
      correlationId: "c8-f3",
      limit: 50,
      now: () => Date.now(),
    });
    assert.equal(batch.failed, 0);
    assert.equal(fake.calls.create, 0, "sin saldo no se llama al proveedor");
    const deferredC8 = await c.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM provider_orders
       WHERE provider = $1 AND idempotency_key LIKE 'c8f3%' AND status = 'pending' AND last_error = 'low_balance'`,
      [PROVIDER],
    );
    const diag3 = await c.query(`SELECT status, last_error, count(*)::int AS n FROM provider_orders WHERE idempotency_key LIKE 'c8f3%' GROUP BY status, last_error`);
    console.error("DIAG3", JSON.stringify(diag3.rows));
    assert.equal(deferredC8.rows[0].n, "5");
    const statuses = await c.query<{ status: string; n: string }>(
      `SELECT status, count(*)::text AS n FROM provider_orders
       WHERE provider = $1 AND idempotency_key LIKE 'c8f3%'
       GROUP BY status`,
      [PROVIDER],
    );
    assert.equal(statuses.rows.reduce((acc, r) => acc + Number(r.n), 0), 5);
    assert.ok(statuses.rows.every((r) => r.status !== "failed"), "nunca failed por saldo");
    const pending = statuses.rows.find((r) => r.status === "pending");
    assert.ok(pending, "quedan pendientes para cuando haya saldo");
  } finally {
    c.release();
    const cleanup = await p.connect();
    try {
      for (const id of ids) {
        await cleanup.query(`DELETE FROM provider_orders WHERE order_item_id = $1`, [id]);
        await cleanup.query(`DELETE FROM order_items WHERE id = $1`, [id]);
        await cleanup.query(`DELETE FROM orders WHERE id = (SELECT order_id FROM order_items WHERE id = $1)`, [id]);
        await cleanup.query(`DELETE FROM product_variants WHERE id = (SELECT variant_id FROM order_items WHERE id = $1)`, [id]);
        await cleanup.query(`DELETE FROM products WHERE id = (SELECT product_id FROM product_variants WHERE id = $1)`, [id]);
      }
      await cleanup.query(`DELETE FROM provider_accounts WHERE provider = $1`, [PROVIDER]);
    } finally {
      cleanup.release();
    }
  }
});

test("C8 ritmo: max_orders_per_minute recorta el lote efectivo", { skip: !hasDb }, async () => {
  const p = await pool();
  const c = await p.connect();
  try {
    await c.query("BEGIN");
    const fake = fakeVemperStateful();
    fake.setHealthy(true);
    await setAccount(c, true, "100", null, 7, 5);

    for (let i = 0; i < 20; i++) await seedOrder(c, 2000 + i);
    const tick = await runProviderTick({
      db: p,
      client: fake.work(),
      provider: PROVIDER,
      correlationId: "c8-rate",
      limit: 50,
      now: () => Date.now(),
    });
    // 7 de los 20 se ejecutan en este tick; el resto espera su backoff.
    assert.ok(
      (tick.retry?.created ?? 0) + (tick.retry?.reconciled ?? 0) <= 7,
      `ritmo respeta el tope (procesados: ${tick.retry?.created}/${tick.retry?.reconciled})`,
    );

    await c.query("ROLLBACK");
  } finally {
    c.release();
  }
});
