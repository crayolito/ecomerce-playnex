/**
 * U4 — decisión de reembolsos desde Admin (AC-ORD-8/9/9b/10/12, AC-SEC-6).
 * Nivel 3: PG real, cada test en una TX con ROLLBACK. Admin es superficie:
 * las transiciones y el dinero los ejecuta Pagos vía el puerto.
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
import {
  adminMarkRefundDone,
  approveRefundToOriginalMethod,
  approveRefundToWallet,
} from "../../src/features/admin/application/approve-refund.ts";
import { rejectRefund } from "../../src/features/admin/application/reject-refund.ts";
import type { AdminDeps } from "../../src/features/admin/data/admin-mutation.ts";
import { refundDecisionAdapter } from "../../src/features/admin/infra/refund-decision-adapter.ts";
import {
  FORBIDDEN,
  REFUND_ACTION_NOT_ALLOWED,
  REFUND_ALREADY_PROCESSED,
  REFUND_REJECT_REASON_REQUIRED,
  UNAUTHENTICATED,
  VALIDATION_FAILED,
  ERROR_HTTP_STATUS,
} from "../../src/lib/errors/codes.ts";
import type { SessionDTO } from "../../src/lib/session/types.ts";

const available = isHappyPathAvailable();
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

/** `pool` con BEGIN/COMMIT/ROLLBACK → savepoints dentro de la TX del test. */
function savepointPool(c: PoolClient): AdminDeps["pool"] {
  const wrapper = {
    query: (text: string, params?: unknown[]) => {
      if (text === "BEGIN") return c.query("SAVEPOINT rf");
      if (text === "COMMIT") return c.query("RELEASE SAVEPOINT rf");
      if (text === "ROLLBACK") return c.query("ROLLBACK TO SAVEPOINT rf");
      return c.query(text, params);
    },
    release: () => {},
  };
  return {
    connect: async () => wrapper,
    query: (text: string, params?: unknown[]) => c.query(text, params),
  } as unknown as AdminDeps["pool"];
}

function depsFor(client: PoolClient, session: SessionDTO | null): AdminDeps {
  return {
    getSession: async () => session,
    getIp: async () => "203.0.113.5",
    pool: savepointPool(client),
    invalidate: () => {},
    securitySink: () => {},
  };
}

async function seedAdmin(c: PoolClient): Promise<SessionDTO> {
  const userId = randomUUID();
  await c.query(`INSERT INTO users (id, email, password_hash, role) VALUES ($1, $2, 'x', 'admin')`, [
    userId,
    `admin-${userId}@test.local`,
  ]);
  return { userId, role: "admin" };
}

async function seedUser(c: PoolClient): Promise<string> {
  const userId = randomUUID();
  await c.query(`INSERT INTO users (id, email, password_hash, role) VALUES ($1, $2, 'x', 'customer')`, [
    userId,
    `u-${userId}@test.local`,
  ]);
  return userId;
}

type Fixture = { orderId: string; paymentId: string; itemId: string };

/** Pedido `paid` con un ítem y un pago confirmado (registrado o invitado). */
async function seedOrder(c: PoolClient, opts: { userId: string | null; amountBob?: string }): Promise<Fixture> {
  const amount = opts.amountBob ?? "69.60";
  const order = await c.query<{ id: string }>(
    `INSERT INTO orders (
       user_id, guest_email, buyer_type, access_token_hash, status,
       currency, subtotal, discount_total, total, price_audience, fx_rate_to_bob
     ) VALUES ($1, $2, $3, $4, 'paid', 'BOB', $5::numeric, 0, $5::numeric, 'client', '6.960000')
     RETURNING id`,
    [
      opts.userId,
      opts.userId ? null : `g-${randomUUID().slice(0, 8)}@test.local`,
      opts.userId ? "customer" : "guest",
      createHash("sha256").update(randomUUID()).digest(),
      amount,
    ],
  );
  const orderId = order.rows[0].id;
  const productId = randomUUID();
  await c.query(`INSERT INTO products (id, title, slug, status) VALUES ($1, 'P', $2, 'active')`, [
    productId,
    `p-${productId}`,
  ]);
  const variantId = randomUUID();
  await c.query(
    `INSERT INTO product_variants (id, product_id, name, fulfillment_type, price_mode, list_price, is_enabled)
     VALUES ($1, $2, 'v', 'own_stock', 'fixed', 10, true)`,
    [variantId, productId],
  );
  const item = await c.query<{ id: string }>(
    `INSERT INTO order_items (
       order_id, variant_id, product_title, variant_name, fulfillment_type,
       quantity, list_price, unit_price, line_total
     ) VALUES ($1, $2, 'P', 'v', 'own_stock', 1, $3::numeric, $3::numeric, $3::numeric)
     RETURNING id`,
    [orderId, variantId, amount],
  );
  const payment = await c.query<{ id: string }>(
    `INSERT INTO payments (order_id, method_code, status, currency, amount_expected, amount_received, amount_bob, confirmed_at)
     VALUES ($1, 'qr_bob', 'confirmed', 'BOB', $2::numeric, $2::numeric, $2::numeric, now())
     RETURNING id`,
    [orderId, amount],
  );
  return { orderId, paymentId: payment.rows[0].id, itemId: item.rows[0].id };
}

/** Solicitud tal como la crea Pagos: `requested`, prorrateo de la línea. */
async function seedRefund(
  c: PoolClient,
  fixture: Fixture,
  opts: { status?: "requested" | "approved"; amountBob?: string; approvedBy?: string } = {},
): Promise<string> {
  const status = opts.status ?? "requested";
  const refund = await c.query<{ id: string }>(
    `INSERT INTO refunds (order_id, payment_id, order_item_id, amount_bob, destination, status, approved_by, approved_at)
     VALUES ($1, $2, $3, $4::numeric, 'wallet', $5, $6, $7::timestamptz)
     RETURNING id`,
    [
      fixture.orderId,
      fixture.paymentId,
      fixture.itemId,
      opts.amountBob ?? "69.60",
      status,
      status === "approved" ? (opts.approvedBy ?? randomUUID()) : null,
      status === "approved" ? new Date().toISOString() : null,
    ],
  );
  return refund.rows[0].id;
}

test("AC-ORD-8: acreditar a saldo deja done + 1 asiento refund_credit y job", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const userId = await seedUser(c);
    const fixture = await seedOrder(c, { userId });
    const refundId = await seedRefund(c, fixture);

    const result = await approveRefundToWallet(depsFor(c, admin), refundDecisionAdapter, { refundId });
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.deepEqual(result.data, { id: refundId, status: "done" });

    const refund = await c.query<{ status: string; destination: string }>(
      `SELECT status, destination FROM refunds WHERE id = $1`,
      [refundId],
    );
    assert.deepEqual(refund.rows[0], { status: "done", destination: "wallet" });

    const ledger = await c.query<{ amount: string; idempotency_key: string }>(
      `SELECT amount_usd::text AS amount, idempotency_key FROM wallet_ledger WHERE refund_id = $1`,
      [refundId],
    );
    assert.equal(ledger.rowCount, 1);
    assert.equal(ledger.rows[0].amount, "10.00");
    assert.equal(ledger.rows[0].idempotency_key, `refund:${refundId}`);

    const job = await c.query(`SELECT 1 FROM jobs WHERE dedup_key = $1`, [`refund:${refundId}:done`]);
    assert.equal(job.rowCount, 1);

    const audit = await c.query<{ action: string }>(
      `SELECT action FROM audit_log WHERE entity_type = 'refund' AND entity_id = $1`,
      [refundId],
    );
    assert.ok(audit.rows.some((row) => row.action === "refund.approve"));
    assert.ok(audit.rows.some((row) => row.action === "admin.refund.approve"));
  });
});

test("AC-ORD-8: doble aprobación a saldo ⇒ 409 y un solo asiento", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const userId = await seedUser(c);
    const fixture = await seedOrder(c, { userId });
    const refundId = await seedRefund(c, fixture);

    const first = await approveRefundToWallet(depsFor(c, admin), refundDecisionAdapter, { refundId });
    assert.equal(first.ok, true);
    const second = await approveRefundToWallet(depsFor(c, admin), refundDecisionAdapter, { refundId });
    assert.equal(second.ok, false);
    if (second.ok) return;
    assert.equal(second.error.code, REFUND_ALREADY_PROCESSED);
    assert.equal(ERROR_HTTP_STATUS[REFUND_ALREADY_PROCESSED], 409);

    const ledger = await c.query(`SELECT 1 FROM wallet_ledger WHERE refund_id = $1`, [refundId]);
    assert.equal(ledger.rowCount, 1);
  });
});

test("AC-ORD-8: invitado no puede acreditar a saldo", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const fixture = await seedOrder(c, { userId: null });
    const refundId = await seedRefund(c, fixture);

    const result = await approveRefundToWallet(depsFor(c, admin), refundDecisionAdapter, { refundId });
    assert.equal(result.ok, false);
    if (result.ok) return;
    assert.equal(result.error.code, REFUND_ACTION_NOT_ALLOWED);
    assert.equal(ERROR_HTTP_STATUS[REFUND_ACTION_NOT_ALLOWED], 409);

    const refund = await c.query<{ status: string }>(`SELECT status FROM refunds WHERE id = $1`, [refundId]);
    assert.equal(refund.rows[0].status, "requested");
    const ledger = await c.query(`SELECT 1 FROM wallet_ledger WHERE refund_id = $1`, [refundId]);
    assert.equal(ledger.rowCount, 0);
  });
});

test("AC-ORD-9/9b: coordinar queda approved sin ledger y marcar devuelto cierra con external_ref", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const fixture = await seedOrder(c, { userId: null });
    const refundId = await seedRefund(c, fixture);

    const coordinated = await approveRefundToOriginalMethod(depsFor(c, admin), refundDecisionAdapter, {
      refundId,
      externalRef: "TRF-001",
    });
    assert.equal(coordinated.ok, true);
    if (!coordinated.ok) return;
    assert.deepEqual(coordinated.data, { id: refundId, status: "approved" });

    const approved = await c.query<{ status: string; destination: string; external_ref: string }>(
      `SELECT status, destination, external_ref FROM refunds WHERE id = $1`,
      [refundId],
    );
    assert.deepEqual(approved.rows[0], { status: "approved", destination: "original_method", external_ref: "TRF-001" });
    const ledger = await c.query(`SELECT 1 FROM wallet_ledger WHERE refund_id = $1`, [refundId]);
    assert.equal(ledger.rowCount, 0);
    const job = await c.query(`SELECT 1 FROM jobs WHERE dedup_key = $1`, [`refund:${refundId}:approved`]);
    assert.equal(job.rowCount, 1);

    const missingRef = await adminMarkRefundDone(depsFor(c, admin), refundDecisionAdapter, { refundId });
    assert.equal(missingRef.ok, false);
    if (missingRef.ok) return;
    assert.equal(missingRef.error.code, VALIDATION_FAILED);
    assert.equal(ERROR_HTTP_STATUS[VALIDATION_FAILED], 422);

    const done = await adminMarkRefundDone(depsFor(c, admin), refundDecisionAdapter, {
      refundId,
      externalRef: "TRF-001-DONE",
    });
    assert.equal(done.ok, true);
    if (!done.ok) return;
    assert.deepEqual(done.data, { id: refundId, status: "done" });

    const final = await c.query<{ status: string; external_ref: string }>(
      `SELECT status, external_ref FROM refunds WHERE id = $1`,
      [refundId],
    );
    assert.deepEqual(final.rows[0], { status: "done", external_ref: "TRF-001-DONE" });

    // Idempotente: marcar de nuevo no falla ni duplica.
    const again = await adminMarkRefundDone(depsFor(c, admin), refundDecisionAdapter, {
      refundId,
      externalRef: "TRF-001-DONE",
    });
    assert.equal(again.ok, true);
  });
});

test("AC-ORD-10: rechazar deja rejected con motivo solo en audit_log", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const fixture = await seedOrder(c, { userId: null });
    const refundId = await seedRefund(c, fixture);

    const empty = await rejectRefund(depsFor(c, admin), refundDecisionAdapter, { refundId, reason: "   " });
    assert.equal(empty.ok, false);
    if (empty.ok) return;
    assert.equal(empty.error.code, REFUND_REJECT_REASON_REQUIRED);
    assert.equal(ERROR_HTTP_STATUS[REFUND_REJECT_REASON_REQUIRED], 422);

    const rejected = await rejectRefund(depsFor(c, admin), refundDecisionAdapter, {
      refundId,
      reason: "fuera de política",
    });
    assert.equal(rejected.ok, true);
    if (!rejected.ok) return;
    assert.deepEqual(rejected.data, { id: refundId, status: "rejected" });

    const row = await c.query<{ status: string }>(`SELECT status FROM refunds WHERE id = $1`, [refundId]);
    assert.equal(row.rows[0].status, "rejected");

    const audit = await c.query<{ after: unknown }>(
      `SELECT after FROM audit_log WHERE action = 'refund.reject' AND entity_id = $1`,
      [refundId],
    );
    assert.equal(audit.rowCount, 1);
    assert.match(JSON.stringify(audit.rows[0].after), /fuera de política/);

    const again = await rejectRefund(depsFor(c, admin), refundDecisionAdapter, {
      refundId,
      reason: "otra vez",
    });
    assert.equal(again.ok, false);
    if (again.ok) return;
    assert.equal(again.error.code, REFUND_ALREADY_PROCESSED);
  });
});

test("AC-ORD-12: sin sesión 401, no-admin 403, input extra rechazado", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const userId = await seedUser(c);
    const fixture = await seedOrder(c, { userId });
    const refundId = await seedRefund(c, fixture);

    const anonymous = await approveRefundToWallet(depsFor(c, null), refundDecisionAdapter, { refundId });
    assert.equal(anonymous.ok, false);
    if (!anonymous.ok) {
      assert.equal(anonymous.error.code, UNAUTHENTICATED);
      assert.equal(ERROR_HTTP_STATUS[UNAUTHENTICATED], 401);
    }

    const customer: SessionDTO = { userId, role: "customer" };
    const forbidden = await rejectRefund(depsFor(c, customer), refundDecisionAdapter, {
      refundId,
      reason: "x",
    });
    assert.equal(forbidden.ok, false);
    if (!forbidden.ok) {
      assert.equal(forbidden.error.code, FORBIDDEN);
      assert.equal(ERROR_HTTP_STATUS[FORBIDDEN], 403);
    }

    const extra = await approveRefundToOriginalMethod(depsFor(c, admin), refundDecisionAdapter, {
      refundId,
      amountBob: "1.00",
    });
    assert.equal(extra.ok, false);
    if (!extra.ok) assert.equal(extra.error.code, VALIDATION_FAILED);

    const unknown = await approveRefundToWallet(depsFor(c, admin), refundDecisionAdapter, {
      refundId: randomUUID(),
    });
    assert.equal(unknown.ok, false);
    if (!unknown.ok) assert.equal(ERROR_HTTP_STATUS[unknown.error.code], 404);
  });
});
