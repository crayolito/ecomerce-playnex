/**
 * T6 — cola admin de recargas: listado paginado con allowlist DTO, authz,
 * approve atómico/idempotente con crédito ledger, reject con motivo y sin
 * crédito, auditoría y protección contra doble crédito concurrente.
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
import type { AdminDeps } from "../../src/features/admin/data/admin-mutation.ts";
import { fraudAdminCommands } from "../../src/features/antifraud/admin/commands.ts";
import { approveTopup } from "../../src/features/antifraud/application/approve-topup.ts";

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

function savepointPool(c: PoolClient): AdminDeps["pool"] {
  const wrapper = {
    query: (text: string, params?: unknown[]) => {
      if (text === "BEGIN") return c.query("SAVEPOINT fraud_topup_admin");
      if (text === "COMMIT") return c.query("RELEASE SAVEPOINT fraud_topup_admin");
      if (text === "ROLLBACK") return c.query("ROLLBACK TO SAVEPOINT fraud_topup_admin");
      return c.query(text, params);
    },
    release: () => {},
  };
  return {
    connect: async () => wrapper,
    query: (text: string, params?: unknown[]) => c.query(text, params),
  } as unknown as AdminDeps["pool"];
}

function depsFor(
  c: PoolClient,
  session: { userId: string; role: "admin" | "customer" } | null,
): AdminDeps {
  return {
    getSession: async () => session,
    getIp: async () => "203.0.113.7",
    pool: savepointPool(c),
    invalidate: () => {},
  };
}

type Db = { query: PoolClient["query"] };

async function seedAdmin(db: Db): Promise<string> {
  const row = await db.query<{ id: string }>(
    `INSERT INTO users (email, password_hash, role)
     VALUES ($1, 'x', 'admin') RETURNING id`,
    [`topup-admin-${randomUUID()}@test.local`],
  );
  return row.rows[0].id;
}

async function seedCustomer(
  db: Db,
  options: {
    walletBalance?: string | null;
    anonymized?: boolean;
  } = {},
): Promise<{ id: string; email: string }> {
  const email = `topup-user-${randomUUID().slice(0, 8)}@test.local`;
  const row = await db.query<{ id: string }>(
    `INSERT INTO users (email, password_hash, role, anonymized_at)
     VALUES ($1, 'x', 'customer', $2::timestamptz) RETURNING id`,
    [email, options.anonymized ? new Date().toISOString() : null],
  );
  const id = row.rows[0].id;
  if (options.walletBalance !== null) {
    await db.query(
      `INSERT INTO wallets (user_id, balance_usd) VALUES ($1, $2::numeric)`,
      [id, options.walletBalance ?? "0.00"],
    );
  }
  return { id, email };
}

type SeedTopupOptions = {
  userId: string;
  status?: "review" | "created" | "rejected" | "confirmed" | "mismatch";
  amountBob?: string;
  amountUsdtExpected?: string;
  fxRateToBob?: string;
  reviewReason?: string | null;
  failureReason?: string | null;
  providerRef?: string | null;
  createdIp?: string | null;
  createdAt?: string;
};

async function seedTopup(db: Db, options: SeedTopupOptions): Promise<string> {
  const status = options.status ?? "review";
  const createdAt = options.createdAt ?? "2026-12-23T10:00:00.000Z";
  const expiresAt = new Date(new Date(createdAt).getTime() + 15 * 60_000).toISOString();
  const providerRef =
    options.providerRef === undefined
      ? status === "review" || status === "confirmed" || status === "mismatch"
        ? `tx-${randomUUID()}`
        : null
      : options.providerRef;
  const reviewReason =
    options.reviewReason === undefined
      ? status === "review"
        ? "NEW_ACCOUNT_OR_EMAIL,HIGH_VALUE"
        : null
      : options.reviewReason;
  const failureReason =
    options.failureReason === undefined
      ? status === "rejected" || status === "mismatch"
        ? "comprobante observado"
        : null
      : options.failureReason;
  const confirmedAt = status === "confirmed" ? new Date().toISOString() : null;
  const row = await db.query<{ id: string }>(
    `INSERT INTO wallet_topups (
       user_id, amount_bob, base_usdt, amount_usdt_expected, fx_rate_to_bob,
       note_code, status, provider_ref, review_reason, failure_reason,
       token_hash, expires_at, created_at, created_ip, confirmed_at
     ) VALUES (
       $1, $2::numeric, 14.37, $3::numeric, $4::numeric,
       'ABCDE', $5, $6, $7, $8,
       $9, $10::timestamptz, $11::timestamptz, $12::inet, $13::timestamptz
     ) RETURNING id`,
    [
      options.userId,
      options.amountBob ?? "100.00",
      options.amountUsdtExpected ?? "14.37042",
      options.fxRateToBob ?? "6.960000",
      status,
      providerRef,
      reviewReason,
      failureReason,
      randomUUID(),
      expiresAt,
      createdAt,
      options.createdIp === undefined ? "203.0.113.10" : options.createdIp,
      confirmedAt,
    ],
  );
  return row.rows[0].id;
}

test("T6: cola de recargas lista solo review, DTO acotado y paginación por cursor", { skip: gated }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const adminId = await seedAdmin(c);
    const u1 = await seedCustomer(c);
    const u2 = await seedCustomer(c, { anonymized: true });
    const u3 = await seedCustomer(c);
    const uConfirmed = await seedCustomer(c);

    // Fechas antiguas para que estas filas encabecen la cola (orden ASC).
    const t1 = await seedTopup(c, {
      userId: u1.id,
      createdAt: "2000-01-01T00:00:00.000Z",
      amountBob: "110.00",
      amountUsdtExpected: "15.80460",
      fxRateToBob: "6.960000",
      reviewReason: "NEW_ACCOUNT_OR_EMAIL,HIGH_VALUE",
      createdIp: "203.0.113.10",
    });
    const t2 = await seedTopup(c, {
      userId: u2.id,
      createdAt: "2000-01-01T00:01:00.000Z",
      amountBob: "120.00",
      reviewReason: "BURST_ORDERS",
      createdIp: null,
    });
    const t3 = await seedTopup(c, {
      userId: u3.id,
      createdAt: "2000-01-01T00:02:00.000Z",
      reviewReason: "IP_BLOCKED",
    });
    await seedTopup(c, {
      userId: uConfirmed.id,
      status: "confirmed",
      createdAt: "1999-01-01T00:00:00.000Z",
    });

    const commands = fraudAdminCommands(depsFor(c, { userId: adminId, role: "admin" }));
    const page1 = await commands.listTopupQueue({ limit: 2 });
    assert.equal(page1.ok, true, JSON.stringify(page1));
    if (!page1.ok) return;
    assert.deepEqual(
      page1.data.items.map((row) => row.topupId),
      [t1, t2],
    );
    assert.ok(page1.data.nextCursor);
    assert.deepEqual(
      Object.keys(page1.data.items[0]).sort(),
      [
        "amountBob",
        "amountUsd",
        "amountUsdtExpected",
        "createdAt",
        "createdIp",
        "fxRateToBob",
        "reviewReason",
        "status",
        "topupId",
        "userEmail",
        "userId",
      ],
    );
    assert.equal(page1.data.items[0].userEmail, u1.email);
    assert.equal(page1.data.items[0].userId, u1.id);
    assert.equal(page1.data.items[0].amountBob, "110.00");
    assert.equal(page1.data.items[0].amountUsdtExpected, "15.80460000");
    assert.equal(page1.data.items[0].fxRateToBob, "6.96000000");
    assert.equal(page1.data.items[0].reviewReason, "NEW_ACCOUNT_OR_EMAIL,HIGH_VALUE");
    assert.equal(page1.data.items[0].createdIp, "203.0.113.10");
    assert.equal(page1.data.items[0].status, "review");
    assert.doesNotMatch(
      JSON.stringify(page1.data),
      /token|hash|raw_confirmation|rawConfirmation|provider_ref|providerRef/i,
    );
    // Usuario anonimizado: email enmascarado; ID sigue disponible.
    assert.notEqual(page1.data.items[1].userEmail, u2.email);
    assert.match(page1.data.items[1].userEmail, /^t•+@test\.local$/);

    const page2 = await commands.listTopupQueue({
      limit: 2,
      cursor: page1.data.nextCursor,
    });
    assert.equal(page2.ok, true, JSON.stringify(page2));
    if (!page2.ok) return;
    assert.equal(page2.data.items[0]?.topupId, t3);
    assert.ok(!page2.data.items.some((row) => row.topupId === t1 || row.topupId === t2));

    const invalidLimit = await commands.listTopupQueue({ limit: 51 });
    assert.equal(invalidLimit.ok, false);
    if (!invalidLimit.ok) {
      assert.equal(invalidLimit.error.code, "VALIDATION_FAILED");
      assert.ok(invalidLimit.error.fields?.limit);
    }
    const invalidCursor = await commands.listTopupQueue({ cursor: "no-es-cursor" });
    assert.equal(invalidCursor.ok, false);
    if (!invalidCursor.ok) {
      assert.equal(invalidCursor.error.code, "VALIDATION_FAILED");
      assert.ok(invalidCursor.error.fields?.cursor);
    }
  });
});

test("T6: cola de recargas rechaza no-admin y sin sesión", { skip: gated }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const adminId = await seedAdmin(c);
    const customer = await seedCustomer(c);
    const forbidden = await fraudAdminCommands(
      depsFor(c, { userId: customer.id, role: "customer" }),
    ).listTopupQueue({});
    assert.equal(forbidden.ok, false);
    if (!forbidden.ok) assert.equal(forbidden.error.code, "FORBIDDEN");

    const missing = await fraudAdminCommands(depsFor(c, null)).listTopupQueue({});
    assert.equal(missing.ok, false);
    if (!missing.ok) assert.equal(missing.error.code, "UNAUTHENTICATED");

    const ok = await fraudAdminCommands(
      depsFor(c, { userId: adminId, role: "admin" }),
    ).listTopupQueue({});
    assert.equal(ok.ok, true);
  });
});

test("T6: approve acredita una sola vez, asegura wallet y audita", { skip: gated }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const adminId = await seedAdmin(c);
    const user = await seedCustomer(c, { walletBalance: null });
    const topupId = await seedTopup(c, {
      userId: user.id,
      status: "review",
      amountBob: "100.00",
    });
    const commands = fraudAdminCommands(depsFor(c, { userId: adminId, role: "admin" }));

    const first = await commands.approveTopup({ topupId });
    assert.equal(first.ok, true, JSON.stringify(first));
    if (!first.ok) return;
    assert.equal(first.data.status, "approved");
    assert.equal(first.data.topupId, topupId);

    const topup = await c.query<{
      status: string;
      confirmed_at: Date | null;
      reviewed_by: string | null;
      reviewed_at: Date | null;
    }>(
      `SELECT status, confirmed_at, reviewed_by, reviewed_at
       FROM wallet_topups WHERE id = $1`,
      [topupId],
    );
    assert.equal(topup.rows[0].status, "confirmed");
    assert.ok(topup.rows[0].confirmed_at);
    assert.equal(topup.rows[0].reviewed_by, adminId);
    assert.ok(topup.rows[0].reviewed_at);

    const wallet = await c.query<{ balance: string }>(
      `SELECT balance_usd::text AS balance FROM wallets WHERE user_id = $1`,
      [user.id],
    );
    assert.equal(wallet.rows[0].balance, "14.37");

    const ledger = await c.query<{
      entry_type: string;
      amount: string;
      topup_id: string;
      idempotency_key: string;
      created_by: string;
    }>(
      `SELECT entry_type, amount_usd::text AS amount, topup_id,
              idempotency_key, created_by
       FROM wallet_ledger WHERE topup_id = $1`,
      [topupId],
    );
    assert.equal(ledger.rows.length, 1);
    assert.equal(ledger.rows[0].entry_type, "topup_credit");
    assert.equal(ledger.rows[0].amount, "14.37");
    assert.equal(ledger.rows[0].idempotency_key, `topup:${topupId}`);
    assert.equal(ledger.rows[0].created_by, adminId);

    const audit = await c.query<{
      action: string;
      actor_user_id: string;
      entity_type: string;
      entity_id: string;
      after: { status: string; amountBob?: string };
    }>(
      `SELECT action, actor_user_id, entity_type, entity_id, after
       FROM audit_log
       WHERE action = 'antifraud.topup.approve' AND entity_id = $1`,
      [topupId],
    );
    assert.equal(audit.rows.length, 1);
    assert.equal(audit.rows[0].actor_user_id, adminId);
    assert.equal(audit.rows[0].entity_type, "wallet_topup");
    assert.equal(audit.rows[0].after.status, "approved");
    assert.equal(audit.rows[0].after.amountBob, "100.00");

    const second = await commands.approveTopup({ topupId });
    assert.equal(second.ok, true, JSON.stringify(second));
    if (!second.ok) return;
    assert.equal(second.data.status, "already_confirmed");
    const ledgerAfter = await c.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM wallet_ledger WHERE topup_id = $1`,
      [topupId],
    );
    assert.equal(ledgerAfter.rows[0].n, 1);
    const walletAfter = await c.query<{ balance: string }>(
      `SELECT balance_usd::text AS balance FROM wallets WHERE user_id = $1`,
      [user.id],
    );
    assert.equal(walletAfter.rows[0].balance, "14.37");
  });
});

test("T6: approve suma al saldo existente de la billetera", { skip: gated }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const adminId = await seedAdmin(c);
    const user = await seedCustomer(c, { walletBalance: "40.00" });
    const topupId = await seedTopup(c, {
      userId: user.id,
      amountBob: "60.00",
    });
    const out = await fraudAdminCommands(
      depsFor(c, { userId: adminId, role: "admin" }),
    ).approveTopup({ topupId });
    assert.equal(out.ok, true, JSON.stringify(out));
    const wallet = await c.query<{ balance: string }>(
      `SELECT balance_usd::text AS balance FROM wallets WHERE user_id = $1`,
      [user.id],
    );
    assert.equal(wallet.rows[0].balance, "54.37");
  });
});

test("T6: reject valida motivo 3..500, no acredita, audita y es idempotente", { skip: gated }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const adminId = await seedAdmin(c);
    const user = await seedCustomer(c, { walletBalance: "10.00" });
    const topupId = await seedTopup(c, {
      userId: user.id,
      amountBob: "100.00",
    });
    const commands = fraudAdminCommands(depsFor(c, { userId: adminId, role: "admin" }));

    const empty = await commands.rejectTopup({ topupId, reason: "  " });
    assert.equal(empty.ok, false);
    if (!empty.ok) assert.equal(empty.error.code, "FRAUD_REASON_REQUIRED");

    const tooShort = await commands.rejectTopup({ topupId, reason: "ab" });
    assert.equal(tooShort.ok, false);
    if (!tooShort.ok) assert.equal(tooShort.error.code, "FRAUD_REASON_REQUIRED");

    const tooLong = await commands.rejectTopup({
      topupId,
      reason: "x".repeat(501),
    });
    assert.equal(tooLong.ok, false);
    if (!tooLong.ok) {
      assert.equal(tooLong.error.code, "VALIDATION_FAILED");
      assert.ok(tooLong.error.fields?.reason);
    }

    const stillReview = await c.query<{ status: string }>(
      `SELECT status FROM wallet_topups WHERE id = $1`,
      [topupId],
    );
    assert.equal(stillReview.rows[0].status, "review");

    const out = await commands.rejectTopup({
      topupId,
      reason: "  comprobante inválido  ",
    });
    assert.equal(out.ok, true, JSON.stringify(out));
    if (!out.ok) return;
    assert.equal(out.data.status, "rejected");

    const topup = await c.query<{
      status: string;
      failure_reason: string | null;
      reviewed_by: string | null;
      reviewed_at: Date | null;
      confirmed_at: Date | null;
    }>(
      `SELECT status, failure_reason, reviewed_by, reviewed_at, confirmed_at
       FROM wallet_topups WHERE id = $1`,
      [topupId],
    );
    assert.equal(topup.rows[0].status, "rejected");
    assert.equal(topup.rows[0].failure_reason, "comprobante inválido");
    assert.equal(topup.rows[0].reviewed_by, adminId);
    assert.ok(topup.rows[0].reviewed_at);
    assert.equal(topup.rows[0].confirmed_at, null);

    const ledger = await c.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM wallet_ledger WHERE topup_id = $1`,
      [topupId],
    );
    assert.equal(ledger.rows[0].n, 0);
    const wallet = await c.query<{ balance: string }>(
      `SELECT balance_usd::text AS balance FROM wallets WHERE user_id = $1`,
      [user.id],
    );
    assert.equal(wallet.rows[0].balance, "10.00");

    const audit = await c.query<{
      actor_user_id: string;
      entity_type: string;
      after: { status: string; reason?: string };
    }>(
      `SELECT actor_user_id, entity_type, after
       FROM audit_log
       WHERE action = 'antifraud.topup.reject' AND entity_id = $1`,
      [topupId],
    );
    assert.equal(audit.rows.length, 1);
    assert.equal(audit.rows[0].actor_user_id, adminId);
    assert.equal(audit.rows[0].entity_type, "wallet_topup");
    assert.equal(audit.rows[0].after.status, "rejected");
    assert.equal(audit.rows[0].after.reason, "comprobante inválido");

    const second = await commands.rejectTopup({
      topupId,
      reason: "otro motivo distinto",
    });
    assert.equal(second.ok, true, JSON.stringify(second));
    if (!second.ok) return;
    assert.equal(second.data.status, "already_rejected");
    const topupAfter = await c.query<{ failure_reason: string }>(
      `SELECT failure_reason FROM wallet_topups WHERE id = $1`,
      [topupId],
    );
    assert.equal(topupAfter.rows[0].failure_reason, "comprobante inválido");
    const ledgerAfter = await c.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM wallet_ledger WHERE topup_id = $1`,
      [topupId],
    );
    assert.equal(ledgerAfter.rows[0].n, 0);
  });
});

test("T6: estados terminales/inválidos y authz de mutaciones", { skip: gated }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const adminId = await seedAdmin(c);
    const user = await seedCustomer(c);
    const commands = fraudAdminCommands(depsFor(c, { userId: adminId, role: "admin" }));

    const createdId = await seedTopup(c, {
      userId: user.id,
      status: "created",
    });
    const approveCreated = await commands.approveTopup({ topupId: createdId });
    assert.equal(approveCreated.ok, false);
    if (!approveCreated.ok) assert.equal(approveCreated.error.code, "FRAUD_NOT_IN_HOLD");
    const rejectCreated = await commands.rejectTopup({
      topupId: createdId,
      reason: "motivo válido",
    });
    assert.equal(rejectCreated.ok, false);
    if (!rejectCreated.ok) assert.equal(rejectCreated.error.code, "FRAUD_NOT_IN_HOLD");

    const missing = await commands.approveTopup({ topupId: randomUUID() });
    assert.equal(missing.ok, false);
    if (!missing.ok) assert.equal(missing.error.code, "WALLET_TOPUP_NOT_FOUND");

    const user2 = await seedCustomer(c);
    const rejectedId = await seedTopup(c, {
      userId: user2.id,
      status: "rejected",
      failureReason: "rechazo previo",
    });
    const approveRejected = await commands.approveTopup({ topupId: rejectedId });
    assert.equal(approveRejected.ok, false);
    if (!approveRejected.ok) assert.equal(approveRejected.error.code, "FRAUD_ALREADY_RESOLVED");
    const rejectRejected = await commands.rejectTopup({
      topupId: rejectedId,
      reason: "motivo válido",
    });
    assert.equal(rejectRejected.ok, true, JSON.stringify(rejectRejected));
    if (rejectRejected.ok) assert.equal(rejectRejected.data.status, "already_rejected");

    const user3 = await seedCustomer(c);
    const confirmedId = await seedTopup(c, {
      userId: user3.id,
      status: "confirmed",
    });
    const approveConfirmed = await commands.approveTopup({ topupId: confirmedId });
    assert.equal(approveConfirmed.ok, true, JSON.stringify(approveConfirmed));
    if (approveConfirmed.ok) assert.equal(approveConfirmed.data.status, "already_confirmed");
    const rejectConfirmed = await commands.rejectTopup({
      topupId: confirmedId,
      reason: "motivo válido",
    });
    assert.equal(rejectConfirmed.ok, false);
    if (!rejectConfirmed.ok) assert.equal(rejectConfirmed.error.code, "FRAUD_ALREADY_RESOLVED");

    // No-admin y sin sesión: rechazo antes de mutar o aprender el shape.
    for (const session of [
      { userId: user.id, role: "customer" as const },
      null,
    ]) {
      const approve = await fraudAdminCommands(depsFor(c, session)).approveTopup({
        topupId: confirmedId,
      });
      assert.equal(approve.ok, false);
      if (!approve.ok) {
        assert.equal(
          approve.error.code,
          session === null ? "UNAUTHENTICATED" : "FORBIDDEN",
        );
      }
      const reject = await fraudAdminCommands(depsFor(c, session)).rejectTopup({
        topupId: createdId,
        reason: "motivo válido",
      });
      assert.equal(reject.ok, false);
      if (!reject.ok) {
        assert.equal(
          reject.error.code,
          session === null ? "UNAUTHENTICATED" : "FORBIDDEN",
        );
      }
    }
  });
});

test("T6: rate limit de mutaciones admin ⇒ RATE_LIMITED con retryAfterSec", { skip: gated }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const adminId = await seedAdmin(c);
    const user = await seedCustomer(c);
    let now = new Date("2026-12-23T12:00:00.000Z").getTime();
    const deps: AdminDeps = {
      getSession: async () => ({ userId: adminId, role: "admin" }),
      getIp: async () => "203.0.113.7",
      pool: savepointPool(c),
      invalidate: () => {},
      clock: { now: () => new Date(now) },
    };
    const commands = fraudAdminCommands(deps);
    const topupId = await seedTopup(c, { userId: user.id });
    // Rechazos con motivo inválido consumen rate limit antes de validar.
    for (let i = 0; i < 30; i += 1) {
      const out = await commands.rejectTopup({ topupId, reason: "x" });
      assert.equal(out.ok, false);
      if (!out.ok) assert.equal(out.error.code, "FRAUD_REASON_REQUIRED");
    }
    const limited = await commands.rejectTopup({ topupId, reason: "motivo válido" });
    assert.equal(limited.ok, false);
    if (!limited.ok) {
      assert.equal(limited.error.code, "RATE_LIMITED");
      assert.ok(limited.error.retryAfterSec !== undefined);
    }
    // Avanzar la ventana libera el cupo.
    now += 61_000;
    const allowed = await commands.rejectTopup({
      topupId,
      reason: "motivo válido",
    });
    assert.equal(allowed.ok, true, JSON.stringify(allowed));
  });
});

test("T6: dos approves concurrentes ⇒ un solo asiento y un solo crédito", { skip: gated }, async () => {
  const pool = await testPool();
  const setup = await pool.connect();
  const first = await pool.connect();
  const second = await pool.connect();
  let adminId = "";
  let userId = "";
  let topupId = "";
  try {
    adminId = await seedAdmin(setup);
    const user = await seedCustomer(setup, { walletBalance: null });
    userId = user.id;
    topupId = await seedTopup(setup, {
      userId,
      status: "review",
      amountBob: "100.00",
      createdAt: new Date().toISOString(),
    });

    await first.query("BEGIN");
    const won = await approveTopup(first, {
      topupId,
      adminUserId: adminId,
    });
    assert.equal(won.status, "approved");

    await second.query("BEGIN");
    const blocked = approveTopup(second, {
      topupId,
      adminUserId: adminId,
    });
    await new Promise((resolve) => setTimeout(resolve, 150));
    await first.query("COMMIT");

    const lost = await blocked;
    assert.equal(lost.status, "already_confirmed");
    await second.query("ROLLBACK");

    const ledger = await pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM wallet_ledger WHERE topup_id = $1`,
      [topupId],
    );
    assert.equal(ledger.rows[0].n, 1);
    const wallet = await pool.query<{ balance: string }>(
      `SELECT balance_usd::text AS balance FROM wallets WHERE user_id = $1`,
      [userId],
    );
    assert.equal(wallet.rows[0].balance, "14.37");
    const topup = await pool.query<{ status: string }>(
      `SELECT status FROM wallet_topups WHERE id = $1`,
      [topupId],
    );
    assert.equal(topup.rows[0].status, "confirmed");
  } finally {
    await setup.query("ROLLBACK").catch(() => {});
    await first.query("ROLLBACK").catch(() => {});
    await second.query("ROLLBACK").catch(() => {});
    setup.release();
    first.release();
    second.release();
    const userIds = [adminId, userId].filter(Boolean);
    await pool.query(
      `ALTER TABLE wallet_ledger DISABLE TRIGGER trg_wallet_ledger_append_only`,
    );
    await pool.query(`ALTER TABLE audit_log DISABLE TRIGGER trg_audit_log_append_only`);
    try {
      if (topupId) {
        await pool.query(`DELETE FROM audit_log WHERE entity_id = $1`, [topupId]);
      }
      if (userIds.length > 0) {
        await pool.query(`DELETE FROM audit_log WHERE actor_user_id = ANY($1::uuid[])`, [
          userIds,
        ]);
        await pool.query(`DELETE FROM wallet_ledger WHERE user_id = ANY($1::uuid[])`, [
          userIds,
        ]);
      }
    } finally {
      await pool.query(
        `ALTER TABLE wallet_ledger ENABLE TRIGGER trg_wallet_ledger_append_only`,
      );
      await pool.query(`ALTER TABLE audit_log ENABLE TRIGGER trg_audit_log_append_only`);
    }
    if (topupId) await pool.query(`DELETE FROM wallet_topups WHERE id = $1`, [topupId]);
    if (userId) {
      await pool.query(`DELETE FROM wallets WHERE user_id = $1`, [userId]);
      await pool.query(`DELETE FROM users WHERE id = $1`, [userId]);
    }
    if (adminId) await pool.query(`DELETE FROM users WHERE id = $1`, [adminId]);
  }
});
