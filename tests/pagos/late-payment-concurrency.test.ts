/**
 * AC-LP-08/09/10: serialización por lock, carreras confirm vs expire y replays
 * concurrentes contra PostgreSQL real (sin mocks de BD).
 */
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { after, test } from "node:test";
import type { Pool, PoolClient } from "pg";
import {
  ensureSchemaOnce,
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
} from "../../scripts/pg-test-harness.mjs";
import { confirmPayment } from "../../src/features/payments/lib/confirm-payment.ts";
import { applyBinanceQueryToPayment } from "../../src/features/payments/lib/binance-apply-query.ts";
import type { BinanceQueryOrderResult } from "../../src/features/payments/lib/binance-client.ts";
import { expireOrder } from "../../src/features/checkout/lib/expire-order.ts";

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

const gated = !isHappyPathAvailable();
const NOW = new Date("2026-12-15T12:00:00.000Z");
const FUTURE = new Date(NOW.getTime() + 10 * 60_000).toISOString();
const PAST = new Date(NOW.getTime() - 60_000).toISOString();
const clockNow = { now: () => NOW };

type Seeded = { orderId: string; paymentId: string; unitId: string | null };

async function seedOrderPayment(
  pool: Pool,
  input: {
    orderStatus?: string;
    expiresAt: string | null;
    method?: string;
    currency?: string;
    amount?: string;
    withStock?: boolean;
  },
): Promise<Seeded> {
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    const hash = createHash("sha256").update(randomUUID()).digest();
    const order = await c.query<{ id: string }>(
      `INSERT INTO orders (
         guest_email, buyer_type, access_token_hash, status, currency,
         subtotal, discount_total, total, expires_at, price_audience, fx_rate_to_bob
       ) VALUES ($1, 'guest', $2, $3, $4, $5::numeric, 0, $5::numeric, $6::timestamptz, 'client', '6.960000')
       RETURNING id`,
      [
        `conc-${randomUUID().slice(0, 8)}@example.com`,
        hash,
        input.orderStatus ?? "pending_payment",
        input.currency ?? "BOB",
        input.amount ?? "12.00",
        input.expiresAt,
      ],
    );
    const orderId = order.rows[0]!.id;
    let unitId: string | null = null;
    if (input.withStock) {
      const slug = `conc-${randomUUID().slice(0, 8)}`;
      const product = await c.query<{ id: string }>(
        `INSERT INTO products (title, slug, status) VALUES ($1, $2, 'active') RETURNING id`,
        [`T-${slug}`, slug],
      );
      const variant = await c.query<{ id: string }>(
        `INSERT INTO product_variants (
           product_id, name, fulfillment_type, price_mode, list_price, is_enabled,
           price_client_bob_mode, price_client_bob_amount,
           price_reseller_bob_mode, price_reseller_bob_amount
         ) VALUES ($1, 'v', 'own_stock', 'fixed', 12, true, 'manual', 12, 'manual', 12)
         RETURNING id`,
        [product.rows[0]!.id],
      );
      const item = await c.query<{ id: string }>(
        `INSERT INTO order_items (
           order_id, variant_id, product_title, variant_name, fulfillment_type,
           quantity, list_price, unit_price, line_total, fulfillment_status
         ) VALUES ($1, $2, 'T', 'v', 'own_stock', 1, 12, 12, 12, 'reserved')
         RETURNING id`,
        [orderId, variant.rows[0]!.id],
      );
      const unit = await c.query<{ id: string }>(
        `INSERT INTO stock_units (
           variant_id, payload_enc, content_hash, status, order_item_id, reserved_until
         ) VALUES ($1, $2, $3, 'reserved', $4, now() + interval '10 minutes')
         RETURNING id`,
        [
          variant.rows[0]!.id,
          Buffer.from("payload"),
          createHash("sha256").update(randomUUID()).digest(),
          item.rows[0]!.id,
        ],
      );
      unitId = unit.rows[0]!.id;
    }
    const payment = await c.query<{ id: string }>(
      `INSERT INTO payments (
         order_id, method_code, status, currency, amount_expected, amount_bob, provider_ref
       ) VALUES ($1, $2, 'pending', $3, $4::numeric, $5::numeric, $6)
       RETURNING id`,
      [
        orderId,
        input.method ?? "qr_bob",
        input.currency ?? "BOB",
        input.amount ?? "12.00",
        input.method === "binance_pay" ? "69.60" : input.amount ?? "12.00",
        input.method === "binance_pay" ? `prepay-${randomUUID()}` : null,
      ],
    );
    await c.query("COMMIT");
    return { orderId, paymentId: payment.rows[0]!.id, unitId };
  } catch (err) {
    await c.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    c.release();
  }
}

async function inTx<T>(
  pool: Pool,
  fn: (c: PoolClient) => Promise<T>,
): Promise<{ ok: true; value: T } | { ok: false; code: string; message: string }> {
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    const value = await fn(c);
    await c.query("COMMIT");
    return { ok: true, value };
  } catch (err) {
    await c.query("ROLLBACK").catch(() => {});
    const code =
      typeof err === "object" && err !== null && "code" in err
        ? String((err as { code?: unknown }).code)
        : "";
    return {
      ok: false,
      code,
      message: err instanceof Error ? err.message : String(err),
    };
  } finally {
    c.release();
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

test(
  "expireOrder espera lock de orders y luego decide con estado actualizado",
  { skip: gated },
  async () => {
    const pool = await testPool();
    const seeded = await seedOrderPayment(pool, { expiresAt: PAST });
    const holder = await pool.connect();
    try {
      await holder.query("BEGIN");
      await holder.query(`SELECT id FROM orders WHERE id = $1 FOR UPDATE`, [
        seeded.orderId,
      ]);
      const waiting = expireOrder(pool, seeded.orderId);
      let settled = false;
      void waiting.then(() => {
        settled = true;
      });
      await sleep(120);
      assert.equal(settled, false, "expireOrder debe esperar el lock de orders");
      // El dueño del lock marca paid: expire decide con el estado actualizado.
      await holder.query(`UPDATE orders SET status = 'paid' WHERE id = $1`, [
        seeded.orderId,
      ]);
      await holder.query("COMMIT");
      const result = await waiting;
      assert.deepEqual(result, { expired: false, reason: "not_pending" });

      const check = await pool.connect();
      try {
        const row = await check.query<{ status: string }>(
          `SELECT status FROM orders WHERE id = $1`,
          [seeded.orderId],
        );
        assert.equal(row.rows[0]?.status, "paid");
      } finally {
        check.release();
      }
    } catch (err) {
      await holder.query("ROLLBACK").catch(() => {});
      throw err;
    } finally {
      holder.release();
    }
  },
);

test(
  "carreras repetidas confirm/expire no producen deadlock (40P01)",
  { skip: gated },
  async () => {
    const pool = await testPool();
    for (let i = 0; i < 8; i += 1) {
      const seeded = await seedOrderPayment(pool, {
        expiresAt: FUTURE,
        withStock: true,
      });
      const [confirm, expire] = await Promise.all([
        inTx(pool, (c) =>
          confirmPayment(c, {
            paymentId: seeded.paymentId,
            amountReceived: "12.00",
            clock: clockNow,
          }),
        ),
        inTx(pool, (c) => expireOrder(c, seeded.orderId)),
      ]);
      assert.notEqual(confirm.ok ? "" : confirm.code, "40P01");
      assert.notEqual(expire.ok ? "" : expire.code, "40P01");
      assert.equal(confirm.ok, true, confirm.ok ? "" : confirm.message);
      assert.equal(expire.ok, true, expire.ok ? "" : expire.message);
    }
  },
);

test(
  "carrera confirmPayment vs expireOrder sobre pedido vigente: paid+reserved o expired+late_confirmed+available; nunca paid con stock liberado ni pago perdido",
  { skip: gated },
  async () => {
    const pool = await testPool();
    for (let i = 0; i < 10; i += 1) {
      const seeded = await seedOrderPayment(pool, {
        expiresAt: FUTURE,
        withStock: true,
      });
      const [confirm, expire] = await Promise.all([
        inTx(pool, (c) =>
          confirmPayment(c, {
            paymentId: seeded.paymentId,
            amountReceived: "12.00",
            clock: clockNow,
          }),
        ),
        inTx(pool, (c) => expireOrder(c, seeded.orderId)),
      ]);
      assert.equal(confirm.ok, true, confirm.ok ? "" : confirm.message);
      assert.equal(expire.ok, true, expire.ok ? "" : expire.message);
      assert.ok(confirm.ok && expire.ok && "value" in confirm && "value" in expire);
      if (!confirm.ok || !expire.ok) continue;

      const check = await pool.connect();
      try {
        const order = await check.query<{ status: string }>(
          `SELECT status FROM orders WHERE id = $1`,
          [seeded.orderId],
        );
        const pay = await check.query<{ status: string }>(
          `SELECT status FROM payments WHERE id = $1`,
          [seeded.paymentId],
        );
        const unit = await check.query<{ status: string }>(
          `SELECT status FROM stock_units WHERE id = $1`,
          [seeded.unitId],
        );
        const late = await check.query<{ status: string; reason: string }>(
          `SELECT status, reason FROM payment_late_confirmations WHERE payment_id = $1`,
          [seeded.paymentId],
        );
        const jobs = await check.query(`SELECT 1 FROM jobs WHERE dedup_key = $1`, [
          `order.paid:${seeded.orderId}`,
        ]);
        if (confirm.value.outcome === "confirmed") {
          assert.equal(order.rows[0]?.status, "paid");
          assert.equal(pay.rows[0]?.status, "confirmed");
          assert.equal(unit.rows[0]?.status, "reserved");
          assert.equal(late.rowCount, 0);
          assert.equal(jobs.rowCount, 1);
          assert.equal(expire.value.expired, false);
        } else {
          assert.equal(confirm.value.outcome, "late_confirmed");
          assert.equal(order.rows[0]?.status, "expired");
          assert.equal(pay.rows[0]?.status, "late_confirmed");
          assert.equal(unit.rows[0]?.status, "available");
          assert.equal(late.rowCount, 1);
          assert.equal(late.rows[0]?.status, "open");
          assert.equal(late.rows[0]?.reason, "order_expired");
          assert.equal(jobs.rowCount, 0);
          assert.equal(expire.value.expired, true);
        }
        assert.equal(
          order.rows[0]?.status === "paid" && unit.rows[0]?.status === "available",
          false,
          "nunca paid con stock liberado",
        );
      } finally {
        check.release();
      }
    }
  },
);

test(
  "carrera confirmPayment con reloj vencido vs expireOrder: siempre late_confirmed, nunca paid, sin order.paid",
  { skip: gated },
  async () => {
    const pool = await testPool();
    for (let i = 0; i < 8; i += 1) {
      const seeded = await seedOrderPayment(pool, {
        expiresAt: PAST,
        withStock: true,
      });
      const [confirm, expire] = await Promise.all([
        inTx(pool, (c) =>
          confirmPayment(c, {
            paymentId: seeded.paymentId,
            amountReceived: "12.00",
            clock: clockNow,
          }),
        ),
        inTx(pool, (c) => expireOrder(c, seeded.orderId)),
      ]);
      assert.equal(confirm.ok, true, confirm.ok ? "" : confirm.message);
      assert.equal(expire.ok, true, expire.ok ? "" : expire.message);
      if (!confirm.ok) continue;
      assert.equal(confirm.value.outcome, "late_confirmed");
      const check = await pool.connect();
      try {
        const order = await check.query<{ status: string }>(
          `SELECT status FROM orders WHERE id = $1`,
          [seeded.orderId],
        );
        assert.notEqual(order.rows[0]?.status, "paid");
        const late = await check.query<{ reason: string }>(
          `SELECT reason FROM payment_late_confirmations WHERE payment_id = $1`,
          [seeded.paymentId],
        );
        assert.equal(late.rowCount, 1);
        assert.ok(
          ["effective_expired", "order_expired"].includes(late.rows[0]?.reason ?? ""),
        );
        const jobs = await check.query(`SELECT 1 FROM jobs WHERE dedup_key = $1`, [
          `order.paid:${seeded.orderId}`,
        ]);
        assert.equal(jobs.rowCount, 0);
      } finally {
        check.release();
      }
    }
  },
);

test(
  "dos confirmPayment concurrentes tardíos: un solo caso, un solo audit, mismo lateConfirmationId",
  { skip: gated },
  async () => {
    const pool = await testPool();
    const seeded = await seedOrderPayment(pool, { expiresAt: PAST });
    const run = () =>
      inTx(pool, (c) =>
        confirmPayment(c, {
          paymentId: seeded.paymentId,
          amountReceived: "12.00",
          clock: clockNow,
        }),
      );
    const [a, b] = await Promise.all([run(), run()]);
    assert.equal(a.ok, true, a.ok ? "" : a.message);
    assert.equal(b.ok, true, b.ok ? "" : b.message);
    if (!a.ok || !b.ok) return;
    assert.equal(a.value.lateConfirmationId, b.value.lateConfirmationId);
    assert.equal(
      [a.value.alreadyConfirmed, b.value.alreadyConfirmed].filter(Boolean).length,
      1,
    );
    const check = await pool.connect();
    try {
      const cases = await check.query(
        `SELECT 1 FROM payment_late_confirmations WHERE payment_id = $1`,
        [seeded.paymentId],
      );
      assert.equal(cases.rowCount, 1);
      const audits = await check.query(
        `SELECT 1 FROM audit_log WHERE action = 'payments.late_confirmation.recorded' AND entity_id = $1`,
        [seeded.paymentId],
      );
      assert.equal(audits.rowCount, 1);
    } finally {
      check.release();
    }
  },
);

test(
  "webhook y poll concurrentes sobre pedido expirado convergen a un solo late_confirmed",
  { skip: gated },
  async () => {
    const pool = await testPool();
    const seeded = await seedOrderPayment(pool, {
      expiresAt: PAST,
      orderStatus: "expired",
      method: "binance_pay",
      currency: "USD",
      amount: "10.00",
    });
    const query: BinanceQueryOrderResult = {
      status: "PAID",
      fiatCurrency: "USD",
      fiatAmount: "10.00000000",
      totalFee: "0.00",
      raw: {},
    };
    const apply = (source: "webhook" | "poll") =>
      inTx(pool, (c) =>
        applyBinanceQueryToPayment(c, {
          paymentId: seeded.paymentId,
          query,
          source,
          correlationId: `${source}-${seeded.paymentId}`,
          rawConfirmation: { source },
          clock: clockNow,
        }),
      );
    const [webhook, poll] = await Promise.all([apply("webhook"), apply("poll")]);
    assert.equal(webhook.ok, true, webhook.ok ? "" : webhook.message);
    assert.equal(poll.ok, true, poll.ok ? "" : poll.message);
    if (!webhook.ok || !poll.ok) return;
    for (const out of [webhook.value, poll.value]) {
      assert.equal(out.result, "MATCH");
      if (out.result !== "MATCH") return;
      assert.equal(out.outcome, "late_confirmed");
      assert.ok(out.lateConfirmationId);
    }
    if (webhook.value.result !== "MATCH" || poll.value.result !== "MATCH") return;
    assert.equal(webhook.value.lateConfirmationId, poll.value.lateConfirmationId);
    const check = await pool.connect();
    try {
      const late = await check.query(
        `SELECT 1 FROM payment_late_confirmations WHERE payment_id = $1`,
        [seeded.paymentId],
      );
      assert.equal(late.rowCount, 1);
      const audits = await check.query(
        `SELECT 1 FROM audit_log WHERE action = 'payments.late_confirmation.recorded' AND entity_id = $1`,
        [seeded.paymentId],
      );
      assert.equal(audits.rowCount, 1);
      const jobs = await check.query(`SELECT 1 FROM jobs WHERE dedup_key = $1`, [
        `order.paid:${seeded.orderId}`,
      ]);
      assert.equal(jobs.rowCount, 0);
    } finally {
      check.release();
    }
  },
);
