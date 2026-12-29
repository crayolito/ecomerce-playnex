/**
 * AC-LP-02..06: confirmación tardía, idempotencia, auditoría y atomicidad.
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
  withTestTransaction,
} from "../../scripts/pg-test-harness.mjs";
import { confirmPayment } from "../../src/features/payments/lib/confirm-payment.ts";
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
const FIXED_NOW = new Date("2026-12-15T12:00:00.000Z");
const clock = { now: () => FIXED_NOW };

async function seedOrder(
  c: PoolClient,
  input: {
    status?: string;
    expiresAt?: string | null;
    total?: string;
    currency?: string;
    userId?: string | null;
  } = {},
): Promise<string> {
  const hash = createHash("sha256").update(randomUUID()).digest();
  const res = await c.query<{ id: string }>(
    `INSERT INTO orders (
       user_id, guest_email, buyer_type, access_token_hash, status,
       currency, subtotal, discount_total, total, expires_at,
       price_audience, fx_rate_to_bob
     ) VALUES (
       $1, $2, $3, $4, $5,
       $6, $7::numeric, 0, $7::numeric, $8::timestamptz,
       'client', '6.960000'
     ) RETURNING id`,
    [
      input.userId ?? null,
      input.userId ? null : `late-${randomUUID().slice(0, 8)}@example.com`,
      input.userId ? "customer" : "guest",
      hash,
      input.status ?? "pending_payment",
      input.currency ?? "BOB",
      input.total ?? "12.00",
      input.expiresAt === undefined
        ? new Date(FIXED_NOW.getTime() - 60_000).toISOString()
        : input.expiresAt,
    ],
  );
  return res.rows[0]!.id;
}

async function seedPayment(
  c: PoolClient,
  orderId: string,
  input: { method?: string; amount?: string; currency?: string } = {},
): Promise<string> {
  const res = await c.query<{ id: string }>(
    `INSERT INTO payments (
       order_id, method_code, status, currency, amount_expected, amount_bob
     ) VALUES ($1, $2, 'pending', $3, $4::numeric, $4::numeric)
     RETURNING id`,
    [
      orderId,
      input.method ?? "qr_bob",
      input.currency ?? "BOB",
      input.amount ?? "12.00",
    ],
  );
  return res.rows[0]!.id;
}

test(
  "confirmPayment con expires_at vencido y status pending_payment registra late_confirmed sin lanzar",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      const orderId = await seedOrder(c);
      const paymentId = await seedPayment(c, orderId);
      const result = await confirmPayment(c, {
        paymentId,
        amountReceived: "12.00",
        rawConfirmation: { qr_payload: "SECRETO", email: "pii@example.com" },
        clock,
      });
      assert.equal(result.outcome, "late_confirmed");
      assert.equal(result.alreadyConfirmed, false);
      assert.ok(result.lateConfirmationId);

      const pay = await c.query<{
        status: string;
        amount_received: string;
        confirmed_at: string | null;
        failure_reason: string | null;
      }>(
        `SELECT status, amount_received::text AS amount_received, confirmed_at, failure_reason
           FROM payments WHERE id = $1`,
        [paymentId],
      );
      assert.equal(pay.rows[0]?.status, "late_confirmed");
      assert.equal(pay.rows[0]?.amount_received, "12.00000000");
      assert.ok(pay.rows[0]?.confirmed_at);
      assert.equal(pay.rows[0]?.failure_reason, null);

      const order = await c.query<{ status: string; needs_attention: boolean }>(
        `SELECT status, needs_attention FROM orders WHERE id = $1`,
        [orderId],
      );
      assert.equal(order.rows[0]?.status, "pending_payment");
      assert.equal(order.rows[0]?.needs_attention, true);

      const late = await c.query<{
        status: string;
        reason: string;
        source: string;
        correlation_id: string;
      }>(
        `SELECT status, reason, source, correlation_id
           FROM payment_late_confirmations WHERE id = $1`,
        [result.lateConfirmationId],
      );
      assert.equal(late.rows[0]?.status, "open");
      assert.equal(late.rows[0]?.reason, "effective_expired");
      assert.equal(late.rows[0]?.source, "internal");
      assert.ok(late.rows[0]?.correlation_id);

      const jobs = await c.query(`SELECT 1 FROM jobs WHERE dedup_key = $1`, [
        `order.paid:${orderId}`,
      ]);
      assert.equal(jobs.rowCount, 0);
    });
  },
);

test("wallet tardío no inserta purchase_debit ni cambia balance", { skip: gated }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const user = await c.query<{ id: string }>(
      `INSERT INTO users (email, password_hash, role)
       VALUES ($1, 'x', 'customer') RETURNING id`,
      [`late-wallet-${randomUUID().slice(0, 8)}@example.com`],
    );
    const userId = user.rows[0]!.id;
    await c.query(`INSERT INTO wallets (user_id, balance_usd) VALUES ($1, 100)`, [userId]);
    const orderId = await seedOrder(c, { userId, total: "12.00" });
    const paymentId = await seedPayment(c, orderId, { method: "wallet" });
    const result = await confirmPayment(c, {
      paymentId,
      amountReceived: "12.00",
      rawConfirmation: { method: "wallet" },
      clock,
    });
    assert.equal(result.outcome, "late_confirmed");
    const ledger = await c.query(`SELECT 1 FROM wallet_ledger WHERE payment_id = $1`, [
      paymentId,
    ]);
    assert.equal(ledger.rowCount, 0);
    const wallet = await c.query<{ balance: string }>(
      `SELECT balance_usd::text AS balance FROM wallets WHERE user_id = $1`,
      [userId],
    );
    assert.equal(wallet.rows[0]?.balance, "100.00");
  });
});

test(
  "confirmPayment tras expireOrder registra late_confirmed y conserva order expired y stock available",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      const slug = `late-stock-${randomUUID().slice(0, 8)}`;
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
      const orderId = await seedOrder(c, { status: "pending_payment" });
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
      const paymentId = await seedPayment(c, orderId);
      const expired = await expireOrder(c, orderId);
      assert.equal(expired.expired, true);

      const result = await confirmPayment(c, {
        paymentId,
        amountReceived: "12.00",
        clock,
      });
      assert.equal(result.outcome, "late_confirmed");
      const order = await c.query<{ status: string; needs_attention: boolean }>(
        `SELECT status, needs_attention FROM orders WHERE id = $1`,
        [orderId],
      );
      assert.equal(order.rows[0]?.status, "expired");
      assert.equal(order.rows[0]?.needs_attention, true);
      const su = await c.query<{ status: string }>(
        `SELECT status FROM stock_units WHERE id = $1`,
        [unit.rows[0]!.id],
      );
      assert.equal(su.rows[0]?.status, "available");
      const late = await c.query<{ reason: string }>(
        `SELECT reason FROM payment_late_confirmations WHERE id = $1`,
        [result.lateConfirmationId],
      );
      assert.equal(late.rows[0]?.reason, "order_expired");
      const jobs = await c.query(`SELECT 1 FROM jobs WHERE dedup_key = $1`, [
        `order.paid:${orderId}`,
      ]);
      assert.equal(jobs.rowCount, 0);
      const pay = await c.query<{ status: string }>(
        `SELECT status FROM payments WHERE id = $1`,
        [paymentId],
      );
      assert.equal(pay.rows[0]?.status, "late_confirmed");
    });
  },
);

test("confirmPayment sobre cancelled registra reason order_cancelled", { skip: gated }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const orderId = await seedOrder(c, { status: "cancelled", expiresAt: null });
    const paymentId = await seedPayment(c, orderId);
    const result = await confirmPayment(c, { paymentId, amountReceived: "12.00", clock });
    assert.equal(result.outcome, "late_confirmed");
    const late = await c.query<{ reason: string }>(
      `SELECT reason FROM payment_late_confirmations WHERE id = $1`,
      [result.lateConfirmationId],
    );
    assert.equal(late.rows[0]?.reason, "order_cancelled");
    const order = await c.query<{ status: string }>(
      `SELECT status FROM orders WHERE id = $1`,
      [orderId],
    );
    assert.equal(order.rows[0]?.status, "cancelled");
  });
});

test(
  "sobre paid/fulfilling/completed registra reason order_not_payable",
  { skip: gated },
  async () => {
    const pool = await testPool();
    for (const status of ["paid", "fulfilling", "completed"]) {
      await withTestTransaction(pool, async (c) => {
        const orderId = await seedOrder(c, { status, expiresAt: null });
        const paymentId = await seedPayment(c, orderId);
        const result = await confirmPayment(c, {
          paymentId,
          amountReceived: "12.00",
          clock,
        });
        assert.equal(result.outcome, "late_confirmed", status);
        const late = await c.query<{ reason: string }>(
          `SELECT reason FROM payment_late_confirmations WHERE id = $1`,
          [result.lateConfirmationId],
        );
        assert.equal(late.rows[0]?.reason, "order_not_payable", status);
        const jobs = await c.query(`SELECT 1 FROM jobs WHERE dedup_key = $1`, [
          `order.paid:${orderId}`,
        ]);
        assert.equal(jobs.rowCount, 0);
        const order = await c.query<{ status: string }>(
          `SELECT status FROM orders WHERE id = $1`,
          [orderId],
        );
        assert.equal(order.rows[0]?.status, status);
      });
    }
  },
);

test("audit de pago tardío no contiene PII, payload crudo ni montos", { skip: gated }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const email = `pii-${randomUUID().slice(0, 8)}@example.com`;
    const hash = createHash("sha256").update(randomUUID()).digest();
    const order = await c.query<{ id: string }>(
      `INSERT INTO orders (
         guest_email, buyer_type, access_token_hash, status, currency,
         subtotal, discount_total, total, expires_at, price_audience, fx_rate_to_bob
       ) VALUES ($1, 'guest', $2, 'expired', 'BOB', 12, 0, 12, $3, 'client', '6.960000')
       RETURNING id`,
      [email, hash, new Date(FIXED_NOW.getTime() - 60_000).toISOString()],
    );
    const orderId = order.rows[0]!.id;
    const paymentId = await seedPayment(c, orderId);
    const raw = { qr_payload: "QR-SECRET", provider_ref: "PROV-REF", secret: "shh" };
    const result = await confirmPayment(c, {
      paymentId,
      amountReceived: "12.00",
      rawConfirmation: raw,
      correlationId: `corr-${randomUUID()}`,
      clock,
    });
    const audit = await c.query<{
      action: string;
      actor_type: string;
      actor_user_id: string | null;
      entity_type: string;
      entity_id: string;
      before: Record<string, unknown>;
      after: Record<string, unknown>;
      ip: string | null;
      correlation_id: string;
    }>(
      `SELECT action, actor_type, actor_user_id, entity_type, entity_id, before, after, ip::text AS ip, correlation_id
         FROM audit_log WHERE action = 'payments.late_confirmation.recorded' AND entity_id = $1`,
      [paymentId],
    );
    assert.equal(audit.rowCount, 1);
    const row = audit.rows[0]!;
    assert.equal(row.entity_type, "payment");
    assert.equal(row.actor_type, "system");
    assert.equal(row.actor_user_id, null);
    assert.equal(row.ip, null);
    assert.ok(row.correlation_id.length > 0);
    assert.deepEqual(Object.keys(row.before).sort(), ["orderStatus", "paymentStatus"]);
    assert.deepEqual(Object.keys(row.after).sort(), [
      "lateConfirmationId",
      "orderId",
      "paymentStatus",
      "reason",
      "source",
    ]);
    assert.equal(row.after.lateConfirmationId, result.lateConfirmationId);
    const text = JSON.stringify(row);
    for (const forbidden of [email, "QR-SECRET", "PROV-REF", "shh", "12.00", "12.00000000"]) {
      assert.equal(text.includes(forbidden), false, `audit no debe incluir ${forbidden}`);
    }
  });
});

test(
  "replay de confirmación tardía devuelve el mismo lateConfirmationId y no duplica caso/audit/job",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      const orderId = await seedOrder(c);
      const paymentId = await seedPayment(c, orderId);
      const first = await confirmPayment(c, {
        paymentId,
        amountReceived: "12.00",
        rawConfirmation: { first: true },
        clock,
      });
      assert.equal(first.outcome, "late_confirmed");
      const payBefore = await c.query<{ confirmed_at: string; amount_received: string }>(
        `SELECT confirmed_at::text AS confirmed_at, amount_received::text AS amount_received
           FROM payments WHERE id = $1`,
        [paymentId],
      );
      const second = await confirmPayment(c, {
        paymentId,
        amountReceived: "99.00",
        rawConfirmation: { second: true },
        clock: { now: () => new Date(FIXED_NOW.getTime() + 60_000) },
      });
      assert.equal(second.outcome, "late_confirmed");
      assert.equal(second.alreadyConfirmed, true);
      assert.equal(second.lateConfirmationId, first.lateConfirmationId);
      const payAfter = await c.query<{ confirmed_at: string; amount_received: string }>(
        `SELECT confirmed_at::text AS confirmed_at, amount_received::text AS amount_received
           FROM payments WHERE id = $1`,
        [paymentId],
      );
      assert.deepEqual(payAfter.rows[0], payBefore.rows[0]);
      const cases = await c.query(`SELECT 1 FROM payment_late_confirmations WHERE payment_id = $1`, [paymentId]);
      assert.equal(cases.rowCount, 1);
      const audits = await c.query(
        `SELECT 1 FROM audit_log WHERE action = 'payments.late_confirmation.recorded' AND entity_id = $1`,
        [paymentId],
      );
      assert.equal(audits.rowCount, 1);
      const jobs = await c.query(`SELECT 1 FROM jobs WHERE dedup_key = $1`, [
        `order.paid:${orderId}`,
      ]);
      assert.equal(jobs.rowCount, 0);
    });
  },
);

test(
  "fallo inyectado en pago tardío revierte pago, caso, needs_attention y audit",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      const orderId = await seedOrder(c);
      const paymentId = await seedPayment(c, orderId);
      await c.query(`CREATE FUNCTION test_fail_late_audit() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN RAISE EXCEPTION 'fallo inyectado'; END $$`);
      await c.query(
        `CREATE TRIGGER test_fail_late_audit BEFORE INSERT ON audit_log
         FOR EACH ROW WHEN (NEW.action = 'payments.late_confirmation.recorded')
         EXECUTE FUNCTION test_fail_late_audit()`,
      );
      await c.query("SAVEPOINT sp_fail_late");
      await assert.rejects(
        () => confirmPayment(c, { paymentId, amountReceived: "12.00", clock }),
        /fallo inyectado/,
      );
      await c.query("ROLLBACK TO SAVEPOINT sp_fail_late");
      const pay = await c.query<{ status: string }>(
        `SELECT status FROM payments WHERE id = $1`,
        [paymentId],
      );
      assert.equal(pay.rows[0]?.status, "pending");
      const order = await c.query<{ needs_attention: boolean }>(
        `SELECT needs_attention FROM orders WHERE id = $1`,
        [orderId],
      );
      assert.equal(order.rows[0]?.needs_attention, false);
      const cases = await c.query(`SELECT 1 FROM payment_late_confirmations WHERE payment_id = $1`, [paymentId]);
      assert.equal(cases.rowCount, 0);
      const audits = await c.query(
        `SELECT 1 FROM audit_log WHERE action = 'payments.late_confirmation.recorded' AND entity_id = $1`,
        [paymentId],
      );
      assert.equal(audits.rowCount, 0);
    });
  },
);

test("rollback de TX tardía no deja rastros parciales", { skip: gated }, async () => {
  const pool = await testPool();
  const setup = await pool.connect();
  let orderId = "";
  let paymentId = "";
  try {
    await setup.query("BEGIN");
    orderId = await seedOrder(setup);
    paymentId = await seedPayment(setup, orderId);
    await setup.query("COMMIT");
  } finally {
    setup.release();
  }
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    const result = await confirmPayment(c, {
      paymentId,
      amountReceived: "12.00",
      clock,
    });
    assert.equal(result.outcome, "late_confirmed");
    await c.query("ROLLBACK");
  } finally {
    c.release();
  }
  const check = await pool.connect();
  try {
    const pay = await check.query<{ status: string }>(
      `SELECT status FROM payments WHERE id = $1`,
      [paymentId],
    );
    assert.equal(pay.rows[0]?.status, "pending");
    const cases = await check.query(`SELECT 1 FROM payment_late_confirmations WHERE payment_id = $1`, [paymentId]);
    assert.equal(cases.rowCount, 0);
    const order = await check.query<{ needs_attention: boolean }>(
      `SELECT needs_attention FROM orders WHERE id = $1`,
      [orderId],
    );
    assert.equal(order.rows[0]?.needs_attention, false);
  } finally {
    check.release();
  }
});
