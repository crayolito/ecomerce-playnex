/**
 * U10 — confirmación manual de QR BOB (AC-ORD-17, AC-SEC-4/5/6).
 * Nivel 3: PG real, cada test en una TX con ROLLBACK (nunca contamina la base).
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
  confirmQrBobPayment,
} from "../../src/features/admin/application/confirm-qr-payment.ts";
import { listPendingQrPayments, type PendingQrPaymentDTO } from "../../src/features/admin/application/list-pending-qr-payments.ts";
import type { AdminDeps } from "../../src/features/admin/data/admin-mutation.ts";
import { qrConfirmAdapter } from "../../src/features/admin/infra/qr-confirm-adapter.ts";
import { ERROR_HTTP_STATUS } from "../../src/lib/errors/codes.ts";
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
      if (text === "BEGIN") return c.query("SAVEPOINT qr");
      if (text === "COMMIT") return c.query("RELEASE SAVEPOINT qr");
      if (text === "ROLLBACK") return c.query("ROLLBACK TO SAVEPOINT qr");
      return c.query(text, params);
    },
    release: () => {},
  };
  return {
    connect: async () => wrapper,
    query: (text: string, params?: unknown[]) => c.query(text, params),
  } as unknown as AdminDeps["pool"];
}

type TestDeps = AdminDeps & { enterRequestScope: () => Promise<void> };

function depsFor(client: PoolClient, session: SessionDTO | null): TestDeps {
  return {
    getSession: async () => session,
    getIp: async () => "203.0.113.7",
    pool: savepointPool(client),
    invalidate: () => {},
    securitySink: () => {},
    enterRequestScope: async () => {},
  };
}

async function seedAdmin(c: PoolClient): Promise<SessionDTO> {
  const userId = randomUUID();
  await c.query(
    `INSERT INTO users (id, email, password_hash, role) VALUES ($1, $2, 'x', 'admin')`,
    [userId, `admin-${userId}@test.local`],
  );
  return { userId, role: "admin" };
}

type Seeded = { orderId: string; paymentId: string; guestEmail: string };

async function seedPayment(
  c: PoolClient,
  input: {
    method?: string;
    status?: string;
    expiresAt?: string;
    orderExpiresAt?: string;
    createdAt?: string;
    qrPayload?: string;
  } = {},
): Promise<Seeded> {
  const guestEmail = `g-${randomUUID().slice(0, 8)}@test.local`;
  const hash = createHash("sha256").update(randomUUID()).digest();
  const order = await c.query<{ id: string }>(
    `INSERT INTO orders (
       guest_email, buyer_type, access_token_hash, status, currency,
       subtotal, discount_total, total, expires_at, price_audience, fx_rate_to_bob
     ) VALUES ($1, 'guest', $2, 'pending_payment', 'BOB', 15, 0, 15,
               $3::timestamptz, 'client', '6.960000')
     RETURNING id`,
    [
      guestEmail,
      hash,
      input.orderExpiresAt ?? new Date(Date.now() + 20 * 60_000).toISOString(),
    ],
  );
  const orderId = order.rows[0].id;
  const pay = await c.query<{ id: string }>(
    `INSERT INTO payments (
       order_id, method_code, status, currency, amount_expected, amount_bob,
       expires_at, qr_payload, created_at
     ) VALUES ($1, $2, $3, 'BOB', 15, 15, $4::timestamptz, $5, $6::timestamptz)
     RETURNING id`,
    [
      orderId,
      input.method ?? "qr_bob",
      input.status ?? "pending",
      input.expiresAt ?? new Date(Date.now() + 20 * 60_000).toISOString(),
      input.qrPayload ?? null,
      input.createdAt ?? new Date().toISOString(),
    ],
  );
  return { orderId, paymentId: pay.rows[0].id, guestEmail };
}

const confirm = (deps: AdminDeps, paymentId: string) =>
  confirmQrBobPayment(deps, qrConfirmAdapter, { paymentId });

test("pending⇒confirmed: pago, pedido, 1 job y audits de Pagos+Admin", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (client) => {
    const admin = await seedAdmin(client);
    const { orderId, paymentId, guestEmail } = await seedPayment(client);
    const result = await confirm(depsFor(client, admin), paymentId);

    assert.ok(result.ok);
    assert.deepEqual(result.data, {
      paymentId,
      orderId,
      alreadyConfirmed: false,
      outcome: "confirmed",
      lateConfirmationId: null,
    });
    const pay = await client.query<{
      status: string;
      same_amount: boolean;
      raw_confirmation: unknown;
    }>(
      `SELECT status, amount_received = amount_expected AS same_amount, raw_confirmation
         FROM payments WHERE id = $1`,
      [paymentId],
    );
    assert.equal(pay.rows[0].status, "confirmed");
    assert.equal(pay.rows[0].same_amount, true, "monto recibido = amount_expected de la DB");
    assert.doesNotMatch(JSON.stringify(pay.rows[0].raw_confirmation), /qr_payload/i);

    const order = await client.query<{ status: string; paid_at: Date | string | null }>(
      `SELECT status, paid_at FROM orders WHERE id = $1`,
      [orderId],
    );
    assert.equal(order.rows[0].status, "paid");
    assert.notEqual(order.rows[0].paid_at, null, "paid_at se setea al confirmar");
    const jobs = await client.query(`SELECT 1 FROM jobs WHERE dedup_key = $1`, [
      `order.paid:${orderId}`,
    ]);
    assert.equal(jobs.rowCount, 1);

    const audits = await client.query<{
      action: string;
      actor_user_id: string;
      ip: string | null;
      before: unknown;
      after: unknown;
    }>(
      `SELECT action, actor_user_id, ip::text AS ip, before, after
         FROM audit_log
        WHERE action IN ('payments.qr_bob.confirm', 'admin.qr_confirm')
          AND entity_id = $1
        ORDER BY action`,
      [paymentId],
    );
    assert.deepEqual(audits.rows.map((r) => r.action), [
      "admin.qr_confirm",
      "payments.qr_bob.confirm",
    ]);
    // Allowlist: ni email ni monto en el audit de la acción.
    assert.deepEqual(Object.keys(audits.rows[0].after as object).sort(), [
      "alreadyConfirmed",
      "lateConfirmationId",
      "orderId",
      "outcome",
    ]);
    assert.deepEqual(Object.keys(audits.rows[1].after as object).sort(), [
      "alreadyConfirmed",
      "lateConfirmationId",
      "outcome",
      "status",
    ]);
    for (const row of audits.rows) {
      const text = JSON.stringify([row.before, row.after]);
      assert.equal(text.includes(guestEmail), false, "audit sin email del cliente");
      assert.equal(row.actor_user_id, admin.userId);
    }
    assert.ok(audits.rows[0].ip?.startsWith("203.0.113.7"));
  });
});

test("doble confirmación ⇒ alreadyConfirmed:true y 1 solo job", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (client) => {
    const deps = depsFor(client, await seedAdmin(client));
    const { orderId, paymentId } = await seedPayment(client);

    assert.ok((await confirm(deps, paymentId)).ok);
    const firstOrder = await client.query<{ paid_at: Date | string | null }>(
      `SELECT paid_at FROM orders WHERE id = $1`,
      [orderId],
    );
    assert.notEqual(firstOrder.rows[0].paid_at, null);
    const second = await confirm(deps, paymentId);
    assert.ok(second.ok);
    assert.equal(second.data.alreadyConfirmed, true);
    const secondOrder = await client.query<{ paid_at: Date | string | null }>(
      `SELECT paid_at FROM orders WHERE id = $1`,
      [orderId],
    );
    assert.notEqual(secondOrder.rows[0].paid_at, null);
    assert.deepEqual(
      secondOrder.rows[0].paid_at,
      firstOrder.rows[0].paid_at,
      "re-confirmar no cambia paid_at",
    );

    const jobs = await client.query(`SELECT 1 FROM jobs WHERE dedup_key = $1`, [
      `order.paid:${orderId}`,
    ]);
    assert.equal(jobs.rowCount, 1);
    const adminAudits = await client.query(
      `SELECT 1 FROM audit_log WHERE action = 'admin.qr_confirm' AND entity_id = $1`,
      [paymentId],
    );
    assert.equal(adminAudits.rowCount, 2);
  });
});

test("campo extra (amount/status) ⇒ 422 y monto tomado de la DB", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (client) => {
    const deps = depsFor(client, await seedAdmin(client));
    const { paymentId } = await seedPayment(client);

    for (const raw of [
      { paymentId, amount: "1.00" },
      { paymentId, status: "paid" },
    ]) {
      const result = await confirmQrBobPayment(deps, qrConfirmAdapter, raw);
      assert.ok(!result.ok);
      assert.equal(result.error.code, "VALIDATION_FAILED");
      assert.equal(ERROR_HTTP_STATUS.VALIDATION_FAILED, 422);
    }
    const still = await client.query<{ status: string }>(
      `SELECT status FROM payments WHERE id = $1`,
      [paymentId],
    );
    assert.equal(still.rows[0].status, "pending", "un input rechazado no mueve dinero");

    const ok = await confirm(deps, paymentId);
    assert.ok(ok.ok);
    const pay = await client.query<{ same: boolean }>(
      `SELECT amount_received = amount_expected AS same FROM payments WHERE id = $1`,
      [paymentId],
    );
    assert.equal(pay.rows[0].same, true);
  });
});

test("códigos reales: 404 inexistente, 403 método, 409 no pagable", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (client) => {
    const deps = depsFor(client, await seedAdmin(client));

    const missing = await confirm(deps, randomUUID());
    assert.ok(!missing.ok);
    assert.equal(missing.error.code, "ORDER_NOT_FOUND");
    assert.equal(ERROR_HTTP_STATUS.ORDER_NOT_FOUND, 404);

    const wallet = await seedPayment(client, { method: "wallet" });
    const notQr = await confirm(deps, wallet.paymentId);
    assert.ok(!notQr.ok);
    assert.equal(notQr.error.code, "FORBIDDEN");
    assert.equal(ERROR_HTTP_STATUS.FORBIDDEN, 403);

    const expired = await seedPayment(client, {
      status: "expired",
      expiresAt: new Date(Date.now() - 60_000).toISOString(),
    });
    const notPayable = await confirm(deps, expired.paymentId);
    assert.ok(!notPayable.ok);
    assert.equal(notPayable.error.code, "ORDER_NOT_PAYABLE");
    assert.equal(ERROR_HTTP_STATUS.ORDER_NOT_PAYABLE, 409);
  });
});

test("listado FIFO: solo qr_bob abierto, sin payload, con cursor", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (client) => {
    const deps = depsFor(client, await seedAdmin(client));
    const now = Date.now();
    const first = await seedPayment(client, {
      createdAt: new Date(now - 3 * 60_000).toISOString(),
    });
    const second = await seedPayment(client, {
      createdAt: new Date(now - 2 * 60_000).toISOString(),
      qrPayload: "SECRETO-QR",
    });
    await seedPayment(client, { createdAt: new Date(now - 60_000).toISOString() });
    const wallet = await seedPayment(client, { method: "wallet" });
    const binance = await seedPayment(client, { method: "binance_pay" });
    const expired = await seedPayment(client, {
      expiresAt: new Date(now - 60_000).toISOString(),
    });

    // La base del harness puede tener pagos de otras corridas: se recorre todo
    // por cursor y se valida cardinalidad + orden relativo de lo sembrado.
    const items: PendingQrPaymentDTO[] = [];
    let cursor: string | undefined;
    let total = -1;
    for (let page = 0; page < 50; page += 1) {
      const res = await listPendingQrPayments(deps, { limit: 3, cursor });
      assert.ok(res.ok);
      total = res.data.total;
      items.push(...res.data.items);
      if (!res.data.nextCursor) break;
      cursor = res.data.nextCursor;
    }

    const ids = items.map((row) => row.paymentId);
    assert.equal(new Set(ids).size, ids.length, "el cursor no repite filas");
    assert.equal(ids.length, total, "el cursor no pierde filas");
    assert.ok(!ids.includes(wallet.paymentId), "no lista wallet");
    assert.ok(!ids.includes(binance.paymentId), "no lista binance_pay");
    assert.ok(ids.indexOf(first.paymentId) < ids.indexOf(second.paymentId), "FIFO por created_at");
    assert.equal(
      JSON.stringify(items).includes("SECRETO-QR"),
      false,
      "el payload del QR no sale de la BD",
    );
    const mine = items.filter((row) => [
      first.paymentId,
      second.paymentId,
      expired.paymentId,
    ].includes(row.paymentId));
    assert.deepEqual(Object.keys(mine[0]).sort(), [
      "amountExpected",
      "createdAt",
      "currency",
      "expiresAt",
      "isExpired",
      "orderId",
      "paymentId",
      "publicCode",
      "status",
    ]);
    assert.equal(
      items.find((row) => row.paymentId === first.paymentId)?.isExpired,
      false,
      "expires_at futuro no está vencido",
    );
    assert.equal(
      items.find((row) => row.paymentId === expired.paymentId)?.isExpired,
      true,
      "vencido se deriva de expires_at",
    );
  });
});

test("IDOR/BFLA: sin sesión 401, customer/reseller 403, sin mutación", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (client) => {
    const { paymentId } = await seedPayment(client);
    const sessions: Array<{ session: SessionDTO | null; code: string; status: number }> = [
      { session: null, code: "UNAUTHENTICATED", status: 401 },
      { session: { userId: randomUUID(), role: "customer" }, code: "FORBIDDEN", status: 403 },
      { session: { userId: randomUUID(), role: "reseller" }, code: "FORBIDDEN", status: 403 },
    ];
    for (const { session, code, status } of sessions) {
      const deps = depsFor(client, session);
      const write = await confirm(deps, paymentId);
      assert.ok(!write.ok);
      assert.equal(write.error.code, code);
      assert.equal(ERROR_HTTP_STATUS[code], status);

      const read = await listPendingQrPayments(deps, {});
      assert.ok(!read.ok);
      assert.equal(read.error.code, code);
    }
    const pay = await client.query<{ status: string }>(
      `SELECT status FROM payments WHERE id = $1`,
      [paymentId],
    );
    assert.equal(pay.rows[0].status, "pending");
  });
});

test("confirmación QR tardía devuelve outcome late_confirmed y audita sin montos", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (client) => {
    const admin = await seedAdmin(client);
    const past = new Date(Date.now() - 10 * 60_000).toISOString();
    const { orderId, paymentId } = await seedPayment(client, {
      expiresAt: past,
      orderExpiresAt: past,
    });

    const first = await confirm(depsFor(client, admin), paymentId);
    assert.ok(first.ok);
    assert.equal(first.data.paymentId, paymentId);
    assert.equal(first.data.orderId, orderId);
    assert.equal(first.data.alreadyConfirmed, false);
    assert.equal(first.data.outcome, "late_confirmed");
    assert.ok(first.data.lateConfirmationId);

    const replay = await confirm(depsFor(client, admin), paymentId);
    assert.ok(replay.ok);
    assert.equal(replay.data.alreadyConfirmed, true);
    assert.equal(replay.data.outcome, "late_confirmed");
    assert.equal(replay.data.lateConfirmationId, first.data.lateConfirmationId);

    const pay = await client.query<{ status: string }>(
      `SELECT status FROM payments WHERE id = $1`,
      [paymentId],
    );
    assert.equal(pay.rows[0]?.status, "late_confirmed");

    const order = await client.query<{ status: string; needs_attention: boolean }>(
      `SELECT status, needs_attention FROM orders WHERE id = $1`,
      [orderId],
    );
    assert.equal(order.rows[0]?.status, "pending_payment");
    assert.equal(order.rows[0]?.needs_attention, true);

    const jobs = await client.query(`SELECT 1 FROM jobs WHERE dedup_key = $1`, [`order.paid:${orderId}`]);
    assert.equal(jobs.rowCount, 0);

    const adminAudit = await client.query<{ before: unknown; after: Record<string, unknown> }>(
      `SELECT before, after FROM audit_log
        WHERE action = 'admin.qr_confirm' AND entity_id = $1
        ORDER BY id ASC`,
      [paymentId],
    );
    assert.equal(adminAudit.rowCount, 2);
    assert.equal(adminAudit.rows[0]?.before, null);
    assert.deepEqual(Object.keys(adminAudit.rows[0]?.after ?? {}).sort(), [
      "alreadyConfirmed",
      "lateConfirmationId",
      "orderId",
      "outcome",
    ]);
    assert.doesNotMatch(JSON.stringify(adminAudit.rows), /amount|guest|@test\.local/i);

    const moneyAudit = await client.query<{ before: unknown; after: unknown; correlation_id: string | null }>(
      `SELECT before, after, correlation_id FROM audit_log
        WHERE action = 'payments.late_confirmation.recorded' AND entity_id = $1`,
      [paymentId],
    );
    assert.equal(moneyAudit.rowCount, 1);
    assert.ok(moneyAudit.rows[0]?.correlation_id);
    assert.doesNotMatch(JSON.stringify(moneyAudit.rows[0]), /amount|guest|@test\.local/i);
  });
});
