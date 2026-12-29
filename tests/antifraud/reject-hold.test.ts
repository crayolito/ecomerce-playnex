/**
 * AC-R-22 + AC-A3 (DP-1): el rechazo del hold reutiliza la solicitud activa del
 * ítem en la misma TX con lock `orders → refunds`, sin duplicar filas ni créditos.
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
import { processOrderPaid } from "../../src/features/antifraud/application/process-order-paid.ts";
import { rejectHold } from "../../src/features/antifraud/application/reject-hold.ts";

const gated = !isHappyPathAvailable();
let sharedPool: Pool | null = null;

async function testPool(): Promise<Pool> {
  if (!isHappyPathAvailable()) throw new Error("playnex_test no disponible");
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

const HOLD_SETTINGS = `UPDATE fraud_settings
  SET enabled = true, high_value_threshold_bob = 500,
      manual_review_threshold_bob = 2000,
      high_value_threshold_usd = 72, manual_review_threshold_usd = 300,
      score_delay_at = 0, score_hold_at = 20
  WHERE id = true`;

async function seedAdmin(c: PoolClient): Promise<string> {
  const row = await c.query<{ id: string }>(
    `INSERT INTO users (email, password_hash, role)
     VALUES ($1, 'x', 'admin') RETURNING id`,
    [`fraud-admin-${randomUUID()}@test.local`],
  );
  return row.rows[0].id;
}

async function seedUser(c: PoolClient): Promise<string> {
  const row = await c.query<{ id: string }>(
    `INSERT INTO users (email, password_hash, role)
     VALUES ($1, 'x', 'customer') RETURNING id`,
    [`refund-${randomUUID()}@test.local`],
  );
  return row.rows[0].id;
}

type OrderFixture = {
  orderId: string;
  paymentId: string;
  itemId: string;
  guestEmail: string;
};

async function seedPaidOrder(
  c: PoolClient,
  opts: { userId?: string | null; total?: string } = {},
): Promise<OrderFixture> {
  const total = opts.total ?? "10.00";
  const guestEmail = opts.userId ? null : `guest-${randomUUID()}@test.local`;
  const created = await c.query<{ id: string }>(
    `INSERT INTO orders (
       user_id, guest_email, buyer_type, status, currency, subtotal,
       discount_total, total, price_audience, fx_rate_to_bob, paid_at
     ) VALUES ($1, $2, $3, 'paid', 'BOB', $4::numeric, 0, $4::numeric,
               'client', 6.960000, now())
     RETURNING id`,
    [
      opts.userId ?? null,
      guestEmail,
      opts.userId ? "customer" : "guest",
      total,
    ],
  );
  const orderId = created.rows[0].id;

  const productId = randomUUID();
  await c.query(
    `INSERT INTO products (id, title, slug, status)
     VALUES ($1, $2, $3, 'active')`,
    [productId, `P ${productId}`, `p-${productId}`],
  );
  const variantId = randomUUID();
  await c.query(
    `INSERT INTO product_variants
       (id, product_id, name, fulfillment_type, price_mode, list_price, is_enabled)
     VALUES ($1, $2, 'v', 'own_stock', 'fixed', $3::numeric, true)`,
    [variantId, productId, total],
  );
  const item = await c.query<{ id: string }>(
    `INSERT INTO order_items (
       order_id, variant_id, product_title, variant_name, fulfillment_type,
       quantity, list_price, unit_price, line_total
     ) VALUES ($1, $2, 'P', 'v', 'own_stock', 1, $3::numeric, $3::numeric, $3::numeric)
     RETURNING id`,
    [orderId, variantId, total],
  );

  const payment = await c.query<{ id: string }>(
    `INSERT INTO payments (
       order_id, method_code, status, currency, amount_expected, amount_bob,
       confirmed_at, amount_received
     ) VALUES ($1, 'qr_bob', 'confirmed', 'BOB', $2::numeric, $2::numeric, now(), $2::numeric)
     RETURNING id`,
    [orderId, total],
  );

  return {
    orderId,
    paymentId: payment.rows[0].id,
    itemId: item.rows[0].id,
    guestEmail: guestEmail ?? "",
  };
}

async function holdOrder(
  c: PoolClient,
  opts: { userId?: string | null; total?: string } = {},
): Promise<OrderFixture> {
  await c.query(HOLD_SETTINGS);
  const fixture = await seedPaidOrder(c, opts);
  const out = await processOrderPaid(c, {
    orderId: fixture.orderId,
    paymentId: fixture.paymentId,
  });
  assert.equal(out.status, "assessed");
  assert.equal(out.status === "assessed" && out.outcome, "retencion");
  return fixture;
}

type SeedRefundOpts = {
  status: "requested" | "approved" | "done";
  userId: string | null;
  approvedBy?: string;
};

async function seedRefund(
  c: PoolClient,
  fixture: OrderFixture,
  opts: SeedRefundOpts,
): Promise<string> {
  const row = await c.query<{ id: string }>(
    `INSERT INTO refunds (
       order_id, payment_id, order_item_id, amount_bob, destination, status,
       requested_by, approved_by, approved_at, processed_by, processed_at
     ) VALUES (
       $1, $2, $3, 10.00, 'original_method', $4,
       $5,
       $6,
       CASE WHEN $4 IN ('approved','done') THEN now() END,
       $6,
       CASE WHEN $4 = 'done' THEN now() END
     ) RETURNING id`,
    [
      fixture.orderId,
      fixture.paymentId,
      fixture.itemId,
      opts.status,
      opts.userId,
      opts.approvedBy ?? null,
    ],
  );
  return row.rows[0].id;
}

async function countRows(
  c: PoolClient,
  sql: string,
  params: unknown[],
): Promise<number> {
  const out = await c.query<{ n: number }>(sql, params);
  return out.rows[0].n;
}

test(
  "AC-R-22: requested de usuario ⇒ requested→done, 1 fila y 1 asiento refund_credit",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      const admin = await seedAdmin(c);
      const userId = await seedUser(c);
      const fixture = await holdOrder(c, { userId });
      const refundId = await seedRefund(c, fixture, {
        status: "requested",
        userId,
      });

      const result = await rejectHold(c, {
        orderId: fixture.orderId,
        adminUserId: admin,
        paymentId: fixture.paymentId,
        reason: "sospecha de fraude",
      });
      assert.equal(result.status, "rejected");
      if (result.status !== "rejected") return;
      assert.equal(result.refundId, refundId);

      const refunds = await c.query<{ id: string; status: string }>(
        `SELECT id, status FROM refunds WHERE order_item_id = $1`,
        [fixture.itemId],
      );
      assert.equal(refunds.rowCount, 1);
      assert.equal(refunds.rows[0].id, refundId);
      assert.equal(refunds.rows[0].status, "done");

      const ledger = await c.query<{
        amount: string;
        idempotency_key: string;
      }>(
        `SELECT amount_usd::text AS amount, idempotency_key
         FROM wallet_ledger WHERE refund_id = $1`,
        [refundId],
      );
      assert.equal(ledger.rowCount, 1);
      assert.equal(ledger.rows[0].amount, "1.44");
      assert.equal(ledger.rows[0].idempotency_key, `refund:${refundId}`);

      const wallet = await c.query<{ balance: string }>(
        `SELECT balance_usd::text AS balance FROM wallets WHERE user_id = $1`,
        [userId],
      );
      assert.equal(wallet.rows[0].balance, "1.44");
    });
  },
);

test(
  "AC-R-22: requested de invitado ⇒ done sin ledger",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      const admin = await seedAdmin(c);
      const fixture = await holdOrder(c);
      const refundId = await seedRefund(c, fixture, {
        status: "requested",
        userId: null,
      });

      const result = await rejectHold(c, {
        orderId: fixture.orderId,
        adminUserId: admin,
        paymentId: fixture.paymentId,
        reason: "documento inválido",
      });
      assert.equal(result.status, "rejected");

      const refunds = await countRows(
        c,
        `SELECT count(*)::int AS n FROM refunds WHERE order_item_id = $1 AND status = 'done'`,
        [fixture.itemId],
      );
      assert.equal(refunds, 1);
      const ledger = await countRows(
        c,
        `SELECT count(*)::int AS n FROM wallet_ledger WHERE refund_id = $1`,
        [refundId],
      );
      assert.equal(ledger, 0);
    });
  },
);

test(
  "AC-R-22: approved ⇒ done sin ledger nuevo y sin segunda fila",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      const admin = await seedAdmin(c);
      const fixture = await holdOrder(c, { userId: await seedUser(c) });
      const refundId = await seedRefund(c, fixture, {
        status: "approved",
        userId: null,
        approvedBy: admin,
      });

      const result = await rejectHold(c, {
        orderId: fixture.orderId,
        adminUserId: admin,
        paymentId: fixture.paymentId,
        reason: "pago revertido",
      });
      assert.equal(result.status, "rejected");

      const refunds = await c.query<{ id: string; status: string }>(
        `SELECT id, status FROM refunds WHERE order_item_id = $1`,
        [fixture.itemId],
      );
      assert.equal(refunds.rowCount, 1);
      assert.equal(refunds.rows[0].id, refundId);
      assert.equal(refunds.rows[0].status, "done");
      const ledger = await countRows(
        c,
        `SELECT count(*)::int AS n FROM wallet_ledger WHERE refund_id = $1`,
        [refundId],
      );
      assert.equal(ledger, 0);
    });
  },
);

test(
  "AC-R-22: done ⇒ no-op (no inserta ni acredita de nuevo)",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      const admin = await seedAdmin(c);
      const userId = await seedUser(c);
      const fixture = await holdOrder(c, { userId });
      const refundId = await seedRefund(c, fixture, {
        status: "done",
        userId,
        approvedBy: admin,
      });

      const result = await rejectHold(c, {
        orderId: fixture.orderId,
        adminUserId: admin,
        paymentId: fixture.paymentId,
        reason: "ya devuelto",
      });
      assert.equal(result.status, "rejected");

      const refunds = await c.query<{ id: string; status: string }>(
        `SELECT id, status FROM refunds WHERE order_item_id = $1`,
        [fixture.itemId],
      );
      assert.equal(refunds.rowCount, 1);
      assert.equal(refunds.rows[0].id, refundId);
      assert.equal(refunds.rows[0].status, "done");
      const ledger = await countRows(
        c,
        `SELECT count(*)::int AS n FROM wallet_ledger WHERE refund_id = $1`,
        [refundId],
      );
      assert.equal(ledger, 0);
    });
  },
);

test(
  "AC-R-22: sin fila previa ⇒ alta done por ítem (invitado, sin ledger)",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      const admin = await seedAdmin(c);
      const fixture = await holdOrder(c);

      const result = await rejectHold(c, {
        orderId: fixture.orderId,
        adminUserId: admin,
        paymentId: fixture.paymentId,
        reason: "sin retorno",
      });
      assert.equal(result.status, "rejected");
      if (result.status !== "rejected") return;
      assert.equal(result.refundDestination, "original_method");

      const refunds = await c.query<{ id: string; status: string; amount: string }>(
        `SELECT id, status, amount_bob::text AS amount
         FROM refunds WHERE order_item_id = $1`,
        [fixture.itemId],
      );
      assert.equal(refunds.rowCount, 1);
      assert.equal(refunds.rows[0].id, result.refundId);
      assert.equal(refunds.rows[0].status, "done");
      assert.equal(refunds.rows[0].amount, "10.00");
      const ledger = await countRows(
        c,
        `SELECT count(*)::int AS n FROM wallet_ledger WHERE refund_id = $1`,
        [result.refundId],
      );
      assert.equal(ledger, 0);
    });
  },
);

test(
  "AC-R-22: dos rechazos concurrentes del mismo pedido ⇒ un solo efecto",
  { skip: gated },
  async () => {
    const pool = await testPool();
    const setup = await pool.connect();
    const first = await pool.connect();
    const second = await pool.connect();
    let orderId = "";
    let paymentId = "";
    let itemId = "";
    let admin = "";
    let refundId: string | null = null;
    let settingsBefore:
      | {
          enabled: boolean;
          high_value_threshold_bob: string | null;
          manual_review_threshold_bob: string | null;
          score_delay_at: number;
          score_hold_at: number;
        }
      | null = null;
    try {
      // Fixture commiteado: el segundo pedido concurrente debe ver la fila de `orders`.
      // `fraud_settings` es singleton: se captura y se restaura para no contaminar
      // a las demás suites (la conexión de setup no abre TX).
      settingsBefore = (
        await setup.query<{
          enabled: boolean;
          high_value_threshold_bob: string | null;
          manual_review_threshold_bob: string | null;
          score_delay_at: number;
          score_hold_at: number;
        }>(`SELECT enabled, high_value_threshold_bob,
                                  manual_review_threshold_bob, score_delay_at, score_hold_at
                           FROM fraud_settings WHERE id = true`)
      ).rows[0];
      admin = await seedAdmin(setup);
      const fixture = await holdOrder(setup);
      orderId = fixture.orderId;
      paymentId = fixture.paymentId;
      itemId = fixture.itemId;

      await first.query("BEGIN");
      const won = await rejectHold(first, {
        orderId,
        adminUserId: admin,
        paymentId,
        reason: "concurrente A",
      });
      assert.equal(won.status, "rejected");
      if (won.status === "rejected") refundId = won.refundId;

      await second.query("BEGIN");
      const blocked = rejectHold(second, {
        orderId,
        adminUserId: admin,
        paymentId,
        reason: "concurrente B",
      });
      // El segundo queda esperando el lock de `orders`; al liberar la TX gana la idempotencia.
      await new Promise((resolve) => setTimeout(resolve, 100));
      await first.query("COMMIT");

      const lost = await blocked;
      assert.equal(lost.status, "already_resolved");
      await second.query("ROLLBACK");

      const check = await pool.query<{ n: number; status: string | null }>(
        `SELECT count(*)::int AS n, min(status) AS status
         FROM refunds WHERE order_item_id = $1`,
        [itemId],
      );
      assert.equal(check.rows[0].n, 1);
      assert.equal(check.rows[0].status, "done");
      if (refundId) {
        const ledger = await pool.query<{ n: number }>(
          `SELECT count(*)::int AS n FROM wallet_ledger WHERE refund_id = $1`,
          [refundId],
        );
        assert.equal(ledger.rows[0].n, 0);
      }
    } finally {
      try {
        if (first) await first.query("ROLLBACK").catch(() => {});
      } catch {
        /* la TX ya estaba cerrada */
      }
      try {
        if (second) await second.query("ROLLBACK").catch(() => {});
      } catch {
        /* la TX ya estaba cerrada */
      }
      if (settingsBefore) {
        await setup
          .query(
            `UPDATE fraud_settings
             SET enabled = $1, high_value_threshold_bob = $2,
                 manual_review_threshold_bob = $3, score_delay_at = $4,
                 score_hold_at = $5
             WHERE id = true`,
            [
              settingsBefore.enabled,
              settingsBefore.high_value_threshold_bob,
              settingsBefore.manual_review_threshold_bob,
              settingsBefore.score_delay_at,
              settingsBefore.score_hold_at,
            ],
          )
          .catch(() => {});
      }
      if (orderId) {
        // Limpieza de lo que la TX ganadora commiteó (invitado: sin ledger).
        // `antifraud_events` es append-only: su fila queda como fixture histórico.
        const cleanup: Array<[string, unknown[]]> = [
          [`DELETE FROM jobs WHERE payload->>'refundId' = $1`, [refundId ?? ""]],
          ...(refundId
            ? [[`DELETE FROM refunds WHERE id = $1`, [refundId]] as [string, unknown[]]]
            : []),
          [`DELETE FROM fraud_decisions WHERE order_id = $1`, [orderId]],
          [`DELETE FROM conversations WHERE order_id = $1`, [orderId]],
          [`DELETE FROM order_items WHERE order_id = $1`, [orderId]],
          [`DELETE FROM payments WHERE order_id = $1`, [orderId]],
          [`DELETE FROM orders WHERE id = $1`, [orderId]],
        ];
        for (const [sql, params] of cleanup) {
          await pool.query(sql, params).catch(() => {});
        }
      }
      setup.release();
      first.release();
      second.release();
    }
  },
);
