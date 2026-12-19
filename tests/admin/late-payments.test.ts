/**
 * T7 — cola admin de pagos tardíos (AC-LP-12..14).
 * Nivel 3: PG real, cada test en una TX con ROLLBACK.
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
  listLatePayments,
  resolveLatePayment,
} from "../../src/features/admin/application/late-payments.ts";
import type { AdminDeps } from "../../src/features/admin/data/admin-mutation.ts";
import type { Clock } from "../../src/lib/rate-limit/memory-rate-limit.ts";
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

function savepointPool(c: PoolClient, failAuditMatch?: string): AdminDeps["pool"] {
  let seq = 0;
  const wrapper = {
    query: (text: string, params?: unknown[]) => {
      if (text === "BEGIN") {
        seq += 1;
        return c.query(`SAVEPOINT late_${seq}`);
      }
      if (text === "COMMIT") return c.query(`RELEASE SAVEPOINT late_${seq}`);
      if (text === "ROLLBACK") return c.query(`ROLLBACK TO SAVEPOINT late_${seq}`);
      if (failAuditMatch && text.includes("INSERT INTO audit_log") && text.includes(failAuditMatch)) {
        return Promise.reject(new Error(`injected audit failure: ${failAuditMatch}`));
      }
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

function depsFor(
  client: PoolClient,
  session: SessionDTO | null,
  opts: {
    clock?: Clock;
    sink?: AdminDeps["securitySink"];
    failAuditMatch?: string;
  } = {},
): TestDeps {
  return {
    getSession: async () => session,
    getIp: async () => "203.0.113.7",
    pool: savepointPool(client, opts.failAuditMatch),
    invalidate: () => {},
    clock: opts.clock,
    securitySink: opts.sink ?? (() => {}),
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

async function seedLateCase(
  c: PoolClient,
  opts: { createdAt?: string; resolvedBy?: string } = {},
): Promise<{ lateId: string; orderId: string; paymentId: string }> {
  const order = await c.query<{ id: string }>(
    `INSERT INTO orders (
       guest_email, buyer_type, access_token_hash, status, currency,
       subtotal, discount_total, total, expires_at, price_audience, fx_rate_to_bob
     ) VALUES ($1, 'guest', $2, 'pending_payment', 'BOB', 15, 0, 15,
               now() - interval '10 minutes', 'client', '6.960000')
     RETURNING id`,
    [`guest-${randomUUID().slice(0, 8)}@test.local`, randomUUID().replaceAll("-", "")],
  );
  const orderId = order.rows[0].id;
  const pay = await c.query<{ id: string }>(
    `INSERT INTO payments (
       order_id, method_code, status, currency, amount_expected, amount_bob,
       amount_received, confirmed_at, qr_payload, failure_reason
     ) VALUES ($1, 'qr_bob', 'late_confirmed', 'BOB', 15, 15, 15, now(),
               'QR_BOB|15.00|secret-payload', NULL)
     RETURNING id`,
    [orderId],
  );
  const paymentId = pay.rows[0].id;
  const resolved = Boolean(opts.resolvedBy);
  const late = await c.query<{ id: string }>(
    `INSERT INTO payment_late_confirmations (
       payment_id, order_id, reason, source, correlation_id, status,
       resolved_by, resolved_at, resolution_note, created_at
     ) VALUES (
       $1, $2, 'order_expired', 'admin_manual', $3, $4,
       $5, $6, $7, $8::timestamptz
     ) RETURNING id`,
    [
      paymentId,
      orderId,
      `corr-${randomUUID()}`,
      resolved ? "resolved_fulfilled_manually" : "open",
      opts.resolvedBy ?? null,
      resolved ? new Date().toISOString() : null,
      null,
      opts.createdAt ?? new Date().toISOString(),
    ],
  );
  return { lateId: late.rows[0].id, orderId, paymentId };
}

async function isolateOpenLateCases(c: PoolClient, adminId: string): Promise<void> {
  await c.query(
    `UPDATE payment_late_confirmations
        SET status = 'resolved_discarded', resolved_by = $1, resolved_at = now(),
            resolution_note = 'aislamiento de test'
      WHERE status = 'open'`,
    [adminId],
  );
}

const ALLOWED_KEYS = [
  "amountExpected",
  "amountReceived",
  "correlationId",
  "createdAt",
  "currency",
  "id",
  "methodCode",
  "orderExpiresAt",
  "orderId",
  "orderStatus",
  "paymentId",
  "publicCode",
  "reason",
  "source",
];

test("cola admin lista solo casos open paginados FIFO por (created_at,id) con total estable", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (c) => {
    const admin = await seedAdmin(c);
    // Aísla el listado global de casos abiertos de otras corridas (la TX hace ROLLBACK).
    await isolateOpenLateCases(c, admin.userId);
    const base = Date.parse("2026-01-01T10:00:00.000Z");
    const first = await seedLateCase(c, { createdAt: new Date(base).toISOString() });
    const second = await seedLateCase(c, { createdAt: new Date(base + 1000).toISOString() });
    const third = await seedLateCase(c, { createdAt: new Date(base + 2000).toISOString() });
    await seedLateCase(c, { createdAt: new Date(base).toISOString(), resolvedBy: admin.userId });

    const page1 = await listLatePayments(depsFor(c, admin), { limit: 2 });
    assert.ok(page1.ok);
    assert.equal(page1.data.total, 3);
    assert.deepEqual(page1.data.items.map((item) => item.id), [first.lateId, second.lateId]);
    assert.ok(page1.data.nextCursor);
    for (const item of page1.data.items) {
      assert.deepEqual(Object.keys(item).sort(), ALLOWED_KEYS);
      const serialized = JSON.stringify(item);
      assert.doesNotMatch(serialized, /secret-payload|guest-|@test\.local/);
    }

    const page2 = await listLatePayments(depsFor(c, admin), {
      cursor: page1.data.nextCursor ?? undefined,
      limit: 2,
    });
    assert.ok(page2.ok);
    assert.deepEqual(page2.data.items.map((item) => item.id), [third.lateId]);
    assert.equal(page2.data.nextCursor, null);
    assert.equal(page2.data.total, 3);
  });
});

test("listLatePayments exige admin (401/403)", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (c) => {
    const admin = await seedAdmin(c);
    const noSession = await listLatePayments(depsFor(c, null), {});
    assert.equal(noSession.ok, false);
    if (!noSession.ok) assert.equal(noSession.error.code, "UNAUTHENTICATED");

    const customer = await listLatePayments(depsFor(c, { userId: randomUUID(), role: "customer" }), {});
    assert.equal(customer.ok, false);
    if (!customer.ok) assert.equal(customer.error.code, "FORBIDDEN");

    const badCursor = await listLatePayments(depsFor(c, admin), { cursor: "basura" });
    assert.equal(badCursor.ok, false);
    if (!badCursor.ok) {
      assert.equal(badCursor.error.code, "VALIDATION_FAILED");
      assert.ok(badCursor.error.fields?.cursor);
    }

    const badLimit = await listLatePayments(depsFor(c, admin), { limit: 51 });
    assert.equal(badLimit.ok, false);
    if (!badLimit.ok) assert.equal(badLimit.error.code, "VALIDATION_FAILED");

    const extra = await listLatePayments(
      depsFor(c, admin),
      { limit: 10, orderBy: "id" } as unknown as { limit?: number },
    );
    assert.equal(extra.ok, false);
    if (!extra.ok) assert.equal(extra.error.code, "VALIDATION_FAILED");
  });
});

test("resolveLatePayment registra resolución, resolved_by/at y audits sin mover dinero/pedido/stock", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (c) => {
    const admin = await seedAdmin(c);
    const { lateId, orderId, paymentId } = await seedLateCase(c);
    const beforeOrder = await c.query("SELECT status, needs_attention FROM orders WHERE id = $1", [orderId]);
    const beforePayment = await c.query("SELECT status, amount_received::text AS amount_received FROM payments WHERE id = $1", [paymentId]);

    const result = await resolveLatePayment(depsFor(c, admin), {
      lateConfirmationId: lateId,
      resolution: "fulfilled_manually",
    });
    assert.ok(result.ok);
    assert.deepEqual(result.data, {
      lateConfirmationId: lateId,
      status: "resolved_fulfilled_manually",
    });

    const late = await c.query<{
      status: string;
      resolved_by: string;
      resolved_at: string | null;
      resolution_note: string | null;
      correlation_id: string;
    }>(
      `SELECT status, resolved_by::text AS resolved_by, resolved_at::text AS resolved_at,
              resolution_note, correlation_id
         FROM payment_late_confirmations WHERE id = $1`,
      [lateId],
    );
    assert.equal(late.rows[0]?.status, "resolved_fulfilled_manually");
    assert.equal(late.rows[0]?.resolved_by, admin.userId);
    assert.ok(late.rows[0]?.resolved_at);
    assert.equal(late.rows[0]?.resolution_note, null);

    const paymentAudit = await c.query<{
      actor_type: string;
      actor_user_id: string;
      entity_type: string;
      entity_id: string;
      before: unknown;
      after: unknown;
      correlation_id: string | null;
    }>(
      `SELECT actor_type, actor_user_id::text AS actor_user_id, entity_type, entity_id::text AS entity_id,
              before, after, correlation_id
         FROM audit_log
        WHERE action = 'payments.late_confirmation.resolved' AND entity_id = $1`,
      [lateId],
    );
    assert.equal(paymentAudit.rowCount, 1);
    assert.equal(paymentAudit.rows[0]?.actor_type, "user");
    assert.equal(paymentAudit.rows[0]?.actor_user_id, admin.userId);
    assert.equal(paymentAudit.rows[0]?.entity_type, "payment_late_confirmation");
    assert.equal(paymentAudit.rows[0]?.correlation_id, late.rows[0]?.correlation_id);
    assert.deepEqual(paymentAudit.rows[0]?.before, { status: "open" });
    assert.deepEqual(paymentAudit.rows[0]?.after, { status: "resolved_fulfilled_manually" });

    const adminAudit = await c.query(
      `SELECT 1 FROM audit_log WHERE action = 'admin.late_payment.resolve' AND entity_id = $1`,
      [lateId],
    );
    assert.equal(adminAudit.rowCount, 1);

    const afterOrder = await c.query("SELECT status, needs_attention FROM orders WHERE id = $1", [orderId]);
    assert.deepEqual(afterOrder.rows[0], beforeOrder.rows[0]);
    const afterPayment = await c.query("SELECT status, amount_received::text AS amount_received FROM payments WHERE id = $1", [paymentId]);
    assert.deepEqual(afterPayment.rows[0], beforePayment.rows[0]);
    const jobs = await c.query("SELECT 1 FROM jobs WHERE dedup_key LIKE $1", [`%${orderId}%`]);
    assert.equal(jobs.rowCount, 0);
  });
});

test("resolve discarded: exige motivo 1..300, lo trimea y lo audita en after.reason", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (c) => {
    const admin = await seedAdmin(c);
    const { lateId } = await seedLateCase(c);

    for (const reason of [undefined, "", "   "]) {
      const invalid = await resolveLatePayment(depsFor(c, admin), {
        lateConfirmationId: lateId,
        resolution: "discarded",
        ...(reason === undefined ? {} : { reason }),
      });
      assert.equal(invalid.ok, false);
      if (!invalid.ok) {
        assert.equal(invalid.error.code, "VALIDATION_FAILED");
        assert.ok(invalid.error.fields?.reason);
      }
    }

    const tooLong = await resolveLatePayment(depsFor(c, admin), {
      lateConfirmationId: lateId,
      resolution: "discarded",
      reason: "x".repeat(301),
    });
    assert.equal(tooLong.ok, false);
    if (!tooLong.ok) {
      assert.equal(tooLong.error.code, "VALIDATION_FAILED");
      assert.ok(tooLong.error.fields?.reason);
    }

    const ok = await resolveLatePayment(depsFor(c, admin), {
      lateConfirmationId: lateId,
      resolution: "discarded",
      reason: "  confirmado por error del cliente  ",
    });
    assert.ok(ok.ok);
    assert.equal(ok.data.status, "resolved_discarded");
    const late = await c.query<{ resolution_note: string }>(
      `SELECT resolution_note FROM payment_late_confirmations WHERE id = $1`,
      [lateId],
    );
    assert.equal(late.rows[0]?.resolution_note, "confirmado por error del cliente");
    const audit = await c.query<{ after: { status: string; reason?: string } }>(
      `SELECT after FROM audit_log
        WHERE action = 'payments.late_confirmation.resolved' AND entity_id = $1`,
      [lateId],
    );
    assert.deepEqual(audit.rows[0]?.after, {
      status: "resolved_discarded",
      reason: "confirmado por error del cliente",
    });
  });
});

test("replay de resolución no produce segundo audit ni cambio", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (c) => {
    const admin = await seedAdmin(c);
    const { lateId } = await seedLateCase(c);

    const first = await resolveLatePayment(depsFor(c, admin), {
      lateConfirmationId: lateId,
      resolution: "refunded_externally",
    });
    assert.ok(first.ok);
    assert.equal(first.data.status, "resolved_refunded_externally");

    const replay = await resolveLatePayment(depsFor(c, admin), {
      lateConfirmationId: lateId,
      resolution: "fulfilled_manually",
    });
    assert.equal(replay.ok, false);
    if (!replay.ok) {
      assert.equal(replay.error.code, "LATE_PAYMENT_ALREADY_RESOLVED");
    }
    assert.equal(ERROR_HTTP_STATUS.LATE_PAYMENT_ALREADY_RESOLVED, 409);

    const late = await c.query<{ status: string; resolved_by: string }>(
      `SELECT status, resolved_by::text AS resolved_by FROM payment_late_confirmations WHERE id = $1`,
      [lateId],
    );
    assert.equal(late.rows[0]?.status, "resolved_refunded_externally");
    assert.equal(late.rows[0]?.resolved_by, admin.userId);
    const paymentAudits = await c.query(
      `SELECT 1 FROM audit_log WHERE action = 'payments.late_confirmation.resolved' AND entity_id = $1`,
      [lateId],
    );
    assert.equal(paymentAudits.rowCount, 1);
    const adminAudits = await c.query(
      `SELECT 1 FROM audit_log WHERE action = 'admin.late_payment.resolve' AND entity_id = $1`,
      [lateId],
    );
    assert.equal(adminAudits.rowCount, 1);
  });
});

test("resolveLatePayment rechaza input extra, no admin, motivo faltante, id inexistente y caso ya resuelto", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (c) => {
    const admin = await seedAdmin(c);
    const { lateId } = await seedLateCase(c);

    const noSession = await resolveLatePayment(depsFor(c, null), {
      lateConfirmationId: lateId,
      resolution: "fulfilled_manually",
    });
    assert.equal(noSession.ok, false);
    if (!noSession.ok) assert.equal(noSession.error.code, "UNAUTHENTICATED");

    const forbidden = await resolveLatePayment(
      depsFor(c, { userId: randomUUID(), role: "customer" }),
      { lateConfirmationId: lateId, resolution: "fulfilled_manually" },
    );
    assert.equal(forbidden.ok, false);
    if (!forbidden.ok) assert.equal(forbidden.error.code, "FORBIDDEN");

    const malformed = await resolveLatePayment(depsFor(c, admin), {
      lateConfirmationId: "no-uuid",
      resolution: "fulfilled_manually",
    });
    assert.equal(malformed.ok, false);
    if (!malformed.ok) {
      assert.equal(malformed.error.code, "VALIDATION_FAILED");
      assert.ok(malformed.error.fields?.lateConfirmationId);
    }

    const badResolution = await resolveLatePayment(depsFor(c, admin), {
      lateConfirmationId: lateId,
      resolution: "inventada",
    });
    assert.equal(badResolution.ok, false);
    if (!badResolution.ok) {
      assert.equal(badResolution.error.code, "VALIDATION_FAILED");
      assert.ok(badResolution.error.fields?.resolution);
    }

    const extra = await resolveLatePayment(depsFor(c, admin), {
      lateConfirmationId: lateId,
      resolution: "fulfilled_manually",
      amountReceived: "1",
    });
    assert.equal(extra.ok, false);
    if (!extra.ok) assert.equal(extra.error.code, "VALIDATION_FAILED");

    const missingReason = await resolveLatePayment(depsFor(c, admin), {
      lateConfirmationId: lateId,
      resolution: "discarded",
    });
    assert.equal(missingReason.ok, false);
    if (!missingReason.ok) {
      assert.equal(missingReason.error.code, "VALIDATION_FAILED");
      assert.ok(missingReason.error.fields?.reason);
    }

    const already = await seedLateCase(c, { resolvedBy: admin.userId });
    const resolvedAgain = await resolveLatePayment(depsFor(c, admin), {
      lateConfirmationId: already.lateId,
      resolution: "fulfilled_manually",
    });
    assert.equal(resolvedAgain.ok, false);
    if (!resolvedAgain.ok) {
      assert.equal(resolvedAgain.error.code, "LATE_PAYMENT_ALREADY_RESOLVED");
    }

    const missing = await resolveLatePayment(depsFor(c, admin), {
      lateConfirmationId: randomUUID(),
      resolution: "fulfilled_manually",
    });
    assert.equal(missing.ok, false);
    if (!missing.ok) assert.equal(missing.error.code, "RESOURCE_NOT_FOUND");
  });
});

test("resolve: rate limit propio 60/h ⇒ 61º RATE_LIMITED + evento rate_limited", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (c) => {
    const admin = await seedAdmin(c);
    const cases: string[] = [];
    for (let i = 0; i < 61; i += 1) {
      const seeded = await seedLateCase(c, {
        createdAt: new Date(Date.parse("2026-02-01T00:00:00.000Z") + i * 1000).toISOString(),
      });
      cases.push(seeded.lateId);
    }

    // Avanza justo >1 min cada 2 llamadas: el techo global (30/min) nunca dispara,
    // el bucket propio (60/h) acumula y bloquea la llamada 61.
    let current = Date.parse("2026-03-01T00:00:00.000Z");
    const clock: Clock = { now: () => new Date(current) };
    const events: Parameters<NonNullable<AdminDeps["securitySink"]>>[0][] = [];

    for (let i = 0; i < 60; i += 1) {
      if (i > 0 && i % 2 === 0) current += 61_000;
      const res = await resolveLatePayment(depsFor(c, admin, { clock, sink: (e) => events.push(e) }), {
        lateConfirmationId: cases[i],
        resolution: "fulfilled_manually",
      });
      assert.ok(res.ok, `call ${i + 1} should succeed: ${JSON.stringify(res)}`);
    }

    const blocked = await resolveLatePayment(depsFor(c, admin, { clock, sink: (e) => events.push(e) }), {
      lateConfirmationId: cases[60],
      resolution: "fulfilled_manually",
    });
    assert.equal(blocked.ok, false);
    if (!blocked.ok) {
      assert.equal(blocked.error.code, "RATE_LIMITED");
      assert.ok((blocked.error.retryAfterSec ?? 0) > 0);
    }
    assert.ok(
      events.some(
        (event) =>
          event.event === "rate_limited" &&
          event.action === "admin.late_payment.resolve" &&
          event.userId === admin.userId,
      ),
    );
    const stillOpen = await c.query<{ status: string }>(
      `SELECT status FROM payment_late_confirmations WHERE id = $1`,
      [cases[60]],
    );
    assert.equal(stillOpen.rows[0]?.status, "open");
  });
});


test("DTO de cola admin no expone raw_confirmation, qr_payload, email ni datos de entrega", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (c) => {
    const admin = await seedAdmin(c);
    await isolateOpenLateCases(c, admin.userId);
    const { lateId } = await seedLateCase(c);
    await c.query(
      `UPDATE payments SET checkout_url = 'https://checkout.example/secret' WHERE id = (
         SELECT payment_id FROM payment_late_confirmations WHERE id = $1
       )`,
      [lateId],
    );
    const result = await listLatePayments(depsFor(c, admin), { limit: 50 });
    assert.ok(result.ok);
    const item = result.data.items.find((row) => row.id === lateId);
    assert.ok(item);
    assert.deepEqual(Object.keys(item).sort(), ALLOWED_KEYS);
    const json = JSON.stringify(item);
    assert.doesNotMatch(json, /raw_confirmation|qr_payload|checkout_url|secret-payload|guest-|@test\.local|shipping|delivery/i);
  });
});

test("pago tardío aparece en la cola y desaparece al resolverlo", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (c) => {
    const admin = await seedAdmin(c);
    await isolateOpenLateCases(c, admin.userId);
    const { lateId } = await seedLateCase(c);

    const before = await listLatePayments(depsFor(c, admin), { limit: 50 });
    assert.ok(before.ok);
    assert.ok(before.data.items.some((item) => item.id === lateId));
    const totalBefore = before.data.total;

    const resolved = await resolveLatePayment(depsFor(c, admin), {
      lateConfirmationId: lateId,
      resolution: "fulfilled_manually",
    });
    assert.ok(resolved.ok);

    const after = await listLatePayments(depsFor(c, admin), { limit: 50 });
    assert.ok(after.ok);
    assert.equal(after.data.items.some((item) => item.id === lateId), false);
    assert.equal(after.data.total, totalBefore - 1);
  });
});

test("fallo de audit revierte la resolución y deja el caso open", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (c) => {
    const admin = await seedAdmin(c);
    const { lateId } = await seedLateCase(c);
    const deps = depsFor(c, admin, { failAuditMatch: "payments.late_confirmation.resolved" });
    const result = await resolveLatePayment(deps, {
      lateConfirmationId: lateId,
      resolution: "fulfilled_manually",
    });
    assert.equal(result.ok, false);
    const late = await c.query<{
      status: string;
      resolved_by: string | null;
      resolved_at: string | null;
    }>(
      `SELECT status, resolved_by::text AS resolved_by, resolved_at::text AS resolved_at
         FROM payment_late_confirmations WHERE id = $1`,
      [lateId],
    );
    assert.equal(late.rows[0]?.status, "open");
    assert.equal(late.rows[0]?.resolved_by, null);
    assert.equal(late.rows[0]?.resolved_at, null);
    const audits = await c.query(
      `SELECT 1 FROM audit_log WHERE entity_id = $1
          AND action IN ('payments.late_confirmation.resolved', 'admin.late_payment.resolve')`,
      [lateId],
    );
    assert.equal(audits.rowCount, 0);
  });
});

test("audit_log sigue append-only para auditoría de pagos tardíos", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (c) => {
    const admin = await seedAdmin(c);
    const { lateId } = await seedLateCase(c);
    const resolved = await resolveLatePayment(depsFor(c, admin), {
      lateConfirmationId: lateId,
      resolution: "fulfilled_manually",
    });
    assert.ok(resolved.ok);

    await c.query("SAVEPOINT sp_audit_update");
    await assert.rejects(
      () =>
        c.query(
          `UPDATE audit_log SET after = '{}'::jsonb
            WHERE action = 'payments.late_confirmation.resolved' AND entity_id = $1`,
          [lateId],
        ),
      /append-only/,
    );
    await c.query("ROLLBACK TO SAVEPOINT sp_audit_update");

    await c.query("SAVEPOINT sp_audit_delete");
    await assert.rejects(
      () =>
        c.query(
          `DELETE FROM audit_log
            WHERE action = 'payments.late_confirmation.resolved' AND entity_id = $1`,
          [lateId],
        ),
      /append-only/,
    );
    await c.query("ROLLBACK TO SAVEPOINT sp_audit_delete");
  });
});
