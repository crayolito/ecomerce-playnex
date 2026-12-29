/** Every S9 wallet movement against real PostgreSQL, plus S10 second axis. */
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { z } from "zod";
import type { Pool, PoolClient } from "pg";
import { isHappyPathAvailable, withTestTransaction } from "../../scripts/pg-test-harness.mjs";
import { withSavepointPool } from "../helpers/pg-savepoint-pool.ts";
import { payWithWallet } from "../../src/features/payments/lib/confirm-payment.ts";
import { approveRefundRequest } from "../../src/features/payments/lib/approve-refund.ts";
import { completeItemRefundToWallet, createRefund } from "../../src/features/payments/lib/refunds.ts";
import { requestRefund } from "../../src/features/payments/lib/request-refund.ts";
import { createWalletTopup } from "../../src/features/payments/lib/wallet-topup.ts";
import { syncBinanceSapiPayments } from "../../src/features/payments/lib/binance-sapi-sync.ts";
import { clearPublishedPaymentQrCache } from "../../src/features/payments/application/published-payment-qr-cache.ts";
import { topupLimitsUsd } from "../../src/features/payments/domain/wallet-topup.ts";
import { fromCents, toCents } from "../../src/features/payments/lib/refund-state.ts";
import { approveTopup } from "../../src/features/antifraud/application/approve-topup.ts";
import { adjustCustomerWallet } from "../../src/features/admin/data/wallet-adjustment.ts";
import { loadAccountWallet } from "../../src/lib/account/queries/account-wallet.ts";
import { loadAccountSummary } from "../../src/lib/account/queries/account-summary.ts";
import { readRefundQueue } from "../../src/features/admin/data/refund-requests.ts";
import { toChatAdminRequestDTO, toChatRequestDTO } from "../../src/features/chat/application/dto.ts";
import { listByOrderId } from "../../src/features/chat/data/conversations.ts";
import { BusinessError } from "../../src/lib/errors/problem.ts";
import {
  balanceUsd,
  credit,
  migration0053,
  openWalletPool,
  publishRate,
  revertToLegacyWallet,
  seedLegacyRefund,
  seedOrder,
  seedTopup,
  seedUser,
} from "./wallet-usd-fixtures.ts";

let shared: Pool | null = null;
const gated = !isHappyPathAvailable();
after(async () => {
  clearPublishedPaymentQrCache();
  if (shared) await shared.end();
});
async function pool(): Promise<Pool> {
  shared ??= await openWalletPool();
  return shared;
}
async function inTx(fn: (c: PoolClient) => Promise<void>) {
  await withTestTransaction(await pool(), fn);
}
const isCode = (code: string) => (e: unknown) => e instanceof BusinessError && e.code === code;

function pay(c: PoolClient, orderId: string, userId: string, amount: string) {
  return payWithWallet(c, {
    orderId,
    userId,
    quotedAmount: amount,
    expiresAt: new Date(Date.now() + 600_000).toISOString(),
    correlationId: `corr-${randomUUID()}`,
  });
}
async function request(c: PoolClient, f: { orderId: string; conversationId: string; itemIds: string[] }, userId: string, i = 0) {
  const r = await requestRefund(
    c,
    { conversationId: f.conversationId, orderId: f.orderId, orderItemId: f.itemIds[i], reason: null, requestedByUserId: userId },
    { isReleasedForRefund: async () => true },
  );
  assert.equal(r.kind, "requested");
  if (r.kind !== "requested") throw new Error("unreachable");
  return r.refundId;
}
const approve = (c: PoolClient, refundId: string, actorUserId: string) =>
  approveRefundRequest(c, { refundId, actorUserId, destination: "wallet", ip: null });
async function storedUsd(c: PoolClient, refundId: string) {
  const r = await c.query<{ usd: string | null; bob: string }>(
    `SELECT amount_usd::text AS usd, amount_bob::text AS bob FROM refunds WHERE id = $1`,
    [refundId],
  );
  return r.rows[0];
}
async function ledgerUsd(c: PoolClient, where: string, id: string) {
  const r = await c.query<{ usd: string }>(
    `SELECT amount_usd::text AS usd FROM wallet_ledger WHERE ${where} = $1 ORDER BY id`,
    [id],
  );
  return r.rows.map((row) => row.usd);
}

test("pagar pedido USD debita orders.total exacto y conserva amount_bob en Bs", { skip: gated }, async () => {
  await inTx(async (c) => {
    const user = await seedUser(c);
    await credit(c, user, "10.00");
    const o = await seedOrder(c, { userId: user, currency: "USD", lines: ["7.25"] });
    await assert.rejects(() => pay(c, o.orderId, user, "0.01"), isCode("AMOUNT_MISMATCH"));
    const r = await pay(c, o.orderId, user, "7.25");
    assert.deepEqual(await ledgerUsd(c, "payment_id", r.paymentId), ["-7.25"]);
    assert.equal(await balanceUsd(c, user), "2.75");
    const p = await c.query(`SELECT amount_bob::text AS b FROM payments WHERE id = $1`, [r.paymentId]);
    assert.equal(p.rows[0].b, "72.50");
    const other = await seedOrder(c, { userId: user, currency: "USD", lines: ["2.76"] });
    await assert.rejects(() => pay(c, other.orderId, user, "2.76"), isCode("INSUFFICIENT_WALLET"));
  });
});

test("pagar pedido histórico BOB debita el equivalente a la tasa del pedido, mínimo 0.01", { skip: gated }, async () => {
  await inTx(async (c) => {
    await publishRate(c, "20");
    const user = await seedUser(c);
    await credit(c, user, "10.00");
    const o = await seedOrder(c, { userId: user, currency: "BOB", lines: ["35.55"] });
    const r = await pay(c, o.orderId, user, "35.55");
    assert.deepEqual(await ledgerUsd(c, "payment_id", r.paymentId), ["-3.56"]);
    const tiny = await seedOrder(c, { userId: user, currency: "BOB", lines: ["0.02"] });
    const t = await pay(c, tiny.orderId, user, "0.02");
    assert.deepEqual(await ledgerUsd(c, "payment_id", t.paymentId), ["-0.01"]);
  });
});

test("recarga pendiente antes de la conversión acredita base_usdt una sola vez", { skip: gated }, async () => {
  await withSavepointPool(await pool(), async (db, c) => {
    await revertToLegacyWallet(c);
    const nowMs = Date.now();
    const user = await seedUser(c);
    const topupId = await seedTopup(c, user, { status: "created", nowMs });
    await c.query(migration0053().up);
    await c.query(`INSERT INTO binance_sapi_sync_state (id) VALUES (true) ON CONFLICT (id) DO NOTHING`);
    const reset = () =>
      c.query(`UPDATE binance_sapi_sync_state SET last_success_at = NULL, last_attempt_at = NULL,
        window_started_at = NULL, calls_in_window = 0, retry_after_until = NULL WHERE id = true`);
    const transactionId = `tx-${randomUUID()}`;
    const fetchImpl: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          code: "000000",
          data: [{ transactionId, transactionTime: nowMs + 60_000, amount: "14.37123", currency: "USDT", note: "PX7K2", orderId: null, orderType: "PAY" }],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    for (let i = 0; i < 2; i++) {
      await reset();
      await syncBinanceSapiPayments({
        pool: db,
        env: { BINANCE_SAPI_API_KEY: "k", BINANCE_SAPI_API_SECRET: "s" },
        manual: true,
        clock: { now: () => new Date(nowMs + 120_000 + i * 60_000) },
        fetchImpl,
      });
    }
    assert.deepEqual(await ledgerUsd(c, "topup_id", topupId), ["14.37"]);
    assert.equal(await balanceUsd(c, user), "14.37");
  });
});

test("recarga en revisión aprobada por admin acredita base_usdt", { skip: gated }, async () => {
  await inTx(async (c) => {
    const user = await seedUser(c);
    const admin = await seedUser(c, "admin");
    const topupId = await seedTopup(c, user, { status: "review" });
    const r = await approveTopup(c, { topupId, adminUserId: admin });
    assert.equal(r.amountUsd, "14.37");
    assert.equal(r.amountBob, "100.00");
    assert.equal((await approveTopup(c, { topupId, adminUserId: admin })).status, "already_confirmed");
    assert.deepEqual(await ledgerUsd(c, "topup_id", topupId), ["14.37"]);
  });
});

async function publishQr(c: PoolClient) {
  const admin = await seedUser(c, "admin");
  await c.query(`UPDATE payment_qr_versions SET status = 'archived', archived_at = now()
    WHERE method_code = 'binance_pay' AND status = 'published'`);
  const key = `payments/usd-qr-${randomUUID()}`;
  await c.query(
    `INSERT INTO payment_qr_versions (method_code, version, status, public_id, format, width, height, bytes, sha256, created_by, published_by, published_at)
     SELECT 'binance_pay', COALESCE(MAX(version), 0) + 1, 'published', $1, 'png', 512, 512, 1024, $2, $3, $3, now()
     FROM payment_qr_versions WHERE method_code = 'binance_pay'`,
    [key, createHash("sha256").update(key).digest(), admin],
  );
  clearPublishedPaymentQrCache();
}

test("pedir recarga en USD fija base_usdt, respeta límites mostrados y tope diario en Bs", { skip: gated }, async () => {
  await withSavepointPool(await pool(), async (db, c) => {
    await publishRate(c, "6.96");
    await publishQr(c);
    const limits = topupLimitsUsd("6.96");
    assert.ok(limits);
    const create = (userId: string, raw: string) =>
      createWalletTopup({ pool: db }, { userId, amountUsdRaw: raw, ip: null });

    const low = await create(await seedUser(c), limits.minUsd);
    assert.equal(low.topup.baseUsdt, limits.minUsd);

    const user = await seedUser(c);
    const high = await create(user, limits.maxUsd);
    assert.equal(high.topup.baseUsdt, limits.maxUsd);
    assert.equal(high.topup.amountBob, "499.94");
    await c.query(
      `UPDATE wallet_topups SET status = 'confirmed', confirmed_at = now(), provider_ref = $2 WHERE user_id = $1`,
      [user, randomUUID()],
    );
    await create(user, limits.maxUsd);
    await c.query(
      `UPDATE wallet_topups SET status = 'confirmed', confirmed_at = now(), provider_ref = $2 WHERE user_id = $1 AND status = 'created'`,
      [user, randomUUID()],
    );
    await assert.rejects(() => create(user, limits.minUsd), isCode("WALLET_TOPUP_DAILY_LIMIT"));

    const other = await seedUser(c);
    await assert.rejects(
      () => create(other, fromCents(toCents(limits.maxUsd) + BigInt(1))),
      isCode("WALLET_TOPUP_INVALID_AMOUNT"),
    );
    await assert.rejects(
      () => createWalletTopup({ pool: db }, { userId: other, amountUsdRaw: "10", amountBobRaw: "50", ip: null }),
      isCode("WALLET_TOPUP_INVALID_AMOUNT"),
    );
    const bob = await createWalletTopup({ pool: db }, { userId: other, amountBobRaw: "100", ip: null });
    assert.equal(bob.topup.baseUsdt, "14.37");
    assert.equal(bob.topup.amountBob, "100.00");
  });
});

test("reembolso USD guarda el prorrateo al solicitar y lo acredita al aprobar", { skip: gated }, async () => {
  await inTx(async (c) => {
    const user = await seedUser(c);
    const f = await seedOrder(c, { userId: user, currency: "USD", lines: ["1.00", "1.00", "1.00"], discount: "1.00", paidBob: "20.00" });
    let last = "";
    for (let i = 0; i < 3; i++) {
      const id = await request(c, f, user, i);
      if (i === 0) assert.deepEqual(await storedUsd(c, id), { usd: "0.67", bob: "6.67" });
      const r = await approve(c, id, user);
      last = r.amountUsd ?? "";
      await assert.rejects(() => approve(c, id, user), isCode("REFUND_ALREADY_PROCESSED"));
    }
    assert.equal(last, "0.66");
    assert.equal(await balanceUsd(c, user), "2.00");
  });
});

test("reembolso de pedido histórico BOB convierte amount_bob con la tasa del pedido", { skip: gated }, async () => {
  await inTx(async (c) => {
    await publishRate(c, "20");
    const user = await seedUser(c);
    const f = await seedOrder(c, { userId: user, currency: "BOB", lines: ["35.55", "0.02"], paidBob: "35.57" });
    const a = await request(c, f, user, 0);
    await approve(c, a, user);
    const b = await request(c, f, user, 1);
    await approve(c, b, user);
    assert.deepEqual(await ledgerUsd(c, "user_id", user), ["3.56", "0.01"]);
  });
});

test("reembolsos abiertos previos a la conversión se acreditan igual con y sin backfill, por los tres caminos", { skip: gated }, async () => {
  await inTx(async (c) => {
    await revertToLegacyWallet(c);
    const user = await seedUser(c);
    const spec = { userId: user, currency: "USD" as const, lines: ["3.33", "1.11", "5.00"], discount: "0.77", fx: "6.96", paidBob: "60.34" };
    const f = await seedOrder(c, spec);
    // 23.18 7.73 34.80 → weights; prorate 60.34
    const amounts = ["21.29", "7.10", "31.95"];
    const ids: string[] = [];
    for (let i = 0; i < 3; i++) ids.push(await seedLegacyRefund(c, f, f.itemIds[i], amounts[i]));
    await c.query(migration0053().up);
    const backfilled = await Promise.all(ids.map(async (id) => (await storedUsd(c, id)).usd));
    await c.query(`UPDATE refunds SET amount_usd = NULL WHERE order_id = $1`, [f.orderId]);

    assert.equal((await approve(c, ids[0], user)).amountUsd, backfilled[0]);
    const order = await c.query(`SELECT id, user_id, currency, fx_rate_to_bob::text AS fx_rate_to_bob, public_code, 'a@example.com' AS user_email, NULL::text AS guest_email FROM orders WHERE id = $1`, [f.orderId]);
    const done = await completeItemRefundToWallet(c, {
      order: order.rows[0],
      orderItemId: f.itemIds[1],
      existingRefund: { id: ids[1], payment_id: f.paymentId, amount_bob: amounts[1], status: "requested" },
      actorUserId: user,
    });
    assert.equal(done.amountUsd, backfilled[1]);
    const all = await createRefund(c, { orderId: f.orderId, paymentId: f.paymentId, requestedBy: user });
    assert.equal(all.amountUsd, "8.67");
    assert.deepEqual(await ledgerUsd(c, "user_id", user), backfilled);
    assert.equal((await storedUsd(c, ids[2])).usd, backfilled[2]);

    const fresh = await seedOrder(c, spec);
    const created = await createRefund(c, { orderId: fresh.orderId, paymentId: fresh.paymentId, requestedBy: user });
    assert.equal(created.amountUsd, "8.67");
    const another = await seedOrder(c, spec);
    const o2 = await c.query(`SELECT id, user_id, currency, fx_rate_to_bob::text AS fx_rate_to_bob, public_code, 'a@example.com' AS user_email, NULL::text AS guest_email FROM orders WHERE id = $1`, [another.orderId]);
    const fresh2 = await completeItemRefundToWallet(c, { order: o2.rows[0], orderItemId: another.itemIds[2], existingRefund: null, actorUserId: user });
    assert.deepEqual(await storedUsd(c, fresh2.refundId), { usd: backfilled[2], bob: amounts[2] });
  });
});

test("ajuste admin en USD, idempotente y auditado con claves USD", { skip: gated }, async () => {
  await inTx(async (c) => {
    const user = await seedUser(c);
    const actor = { userId: await seedUser(c, "admin") };
    const input = { userId: user, direction: "credit" as const, amountUsd: "12.50", note: "ajuste", idempotencyKey: randomUUID() };
    const first = await adjustCustomerWallet(c, input, actor);
    assert.equal(first.data.balanceBeforeUsd, "0.00");
    assert.equal(first.data.balanceAfterUsd, "12.50");
    assert.deepEqual(first.before, { balance_usd: "0.00" });
    assert.deepEqual(first.after, { balance_usd: "12.50", ledger_id: first.data.ledgerId, direction: "credit", amount_usd: "12.50" });
    assert.deepEqual((await adjustCustomerWallet(c, input, actor)).data, first.data);
    assert.equal(await balanceUsd(c, user), "12.50");
    await assert.rejects(
      () => adjustCustomerWallet(c, { ...input, direction: "debit", amountUsd: "12.51", idempotencyKey: randomUUID() }, actor),
      isCode("INSUFFICIENT_WALLET"),
    );
  });
});

test("fallo parcial tras el débito o el crédito revierte saldo, asiento y estado", { skip: gated }, async () => {
  await inTx(async (c) => {
    const user = await seedUser(c);
    await credit(c, user, "10.00");
    const o = await seedOrder(c, { userId: user, currency: "USD", lines: ["4.00"] });
    const f = await seedOrder(c, { userId: user, currency: "USD", lines: ["5.00"], paidBob: "50.00" });
    const refundId = await request(c, f, user);
    await c.query(`CREATE FUNCTION pg_temp.boom() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'boom'; END $$`);
    await c.query(`CREATE TRIGGER boom BEFORE INSERT ON jobs FOR EACH ROW EXECUTE FUNCTION pg_temp.boom()`);
    await assert.rejects(() => pay(c, o.orderId, user, "4.00"), /boom/);
    await c.query("SAVEPOINT sp_refund");
    await assert.rejects(() => approve(c, refundId, user), /boom/);
    await c.query("ROLLBACK TO SAVEPOINT sp_refund");
    assert.equal(await balanceUsd(c, user), "10.00");
    assert.deepEqual(await ledgerUsd(c, "user_id", user), ["10.00"]);
    const s = await c.query(`SELECT status FROM refunds WHERE id = $1`, [refundId]);
    assert.equal(s.rows[0].status, "requested");
  });
});

test("property: pagos y reembolsos aleatorios; saldo = Σ movimientos USD y nunca negativo", { skip: gated }, async () => {
  await inTx(async (c) => {
    let state = 4242;
    const rand = () => (state = (state * 48271) % 2147483647);
    const user = await seedUser(c);
    let expected = BigInt(50_000);
    await credit(c, user, fromCents(expected));
    for (let i = 0; i < 8; i++) {
      const lines = Array.from({ length: 1 + (rand() % 4) }, () => fromCents(BigInt(100 + (rand() % 2000))));
      const o = await seedOrder(c, { userId: user, currency: "USD", lines, discount: fromCents(BigInt(rand() % 90)), fx: "7.13" });
      const r = await pay(c, o.orderId, user, o.total);
      assert.equal(await balanceUsd(c, user), fromCents(expected - toCents(o.total)));
      const refund = await createRefund(c, { orderId: o.orderId, paymentId: r.paymentId, requestedBy: user });
      assert.equal(refund.amountUsd, o.total);
      const extra = BigInt(1 + (rand() % 500));
      await credit(c, user, fromCents(-extra));
      expected -= extra;
    }
    const r = await c.query(
      `SELECT sum(amount_usd)::text AS s, min(balance_after_usd) >= 0 AS ok FROM wallet_ledger WHERE user_id = $1`,
      [user],
    );
    assert.deepEqual(r.rows[0], { s: fromCents(expected), ok: true });
    assert.equal(await balanceUsd(c, user), fromCents(expected));
  });
});

const usdAmount = z.string().regex(/^-?\d+\.\d{2}$/);
const entryBase = { id: z.string(), type: z.string(), createdAt: z.string(), ref: z.string().nullable() };
const walletContract = z.strictObject({
  balanceUsd: usdAmount,
  nextCursor: z.string().nullable(),
  ledger: z.array(
    z.discriminatedUnion("kind", [
      z.strictObject({ ...entryBase, kind: z.literal("usd"), amountUsd: usdAmount, balanceAfterUsd: usdAmount }),
      z.strictObject({ ...entryBase, kind: z.literal("historical"), amountBob: usdAmount, balanceAfterBob: usdAmount }),
    ]),
  ),
});

test("contrato: billetera y resumen exponen USD e históricos, solo del usuario", { skip: gated }, async () => {
  await inTx(async (c) => {
    await revertToLegacyWallet(c);
    await publishRate(c, "10");
    const user = await seedUser(c);
    const other = await seedUser(c);
    await c.query(`INSERT INTO wallets (user_id) VALUES ($1)`, [user]);
    await c.query(`INSERT INTO wallet_ledger (user_id, entry_type, amount, idempotency_key, note, created_by)
      VALUES ($1, 'admin_adjustment', 50, $2, 'old', $1)`, [user, randomUUID()]);
    await c.query(migration0053().up);
    const dto = walletContract.parse(await loadAccountWallet(c, user));
    assert.equal(dto.balanceUsd, "5.00");
    assert.deepEqual(dto.ledger.map((e) => [e.kind, e.type, e.kind === "usd" ? e.amountUsd : e.amountBob]), [
      ["usd", "currency_conversion", "5.00"],
      ["historical", "admin_adjustment", "50.00"],
    ]);
    assert.equal((await loadAccountSummary(c, user))?.balanceUsd, "5.00");
    assert.deepEqual(await loadAccountWallet(c, other), { balanceUsd: "0.00", ledger: [], nextCursor: null });
  });
});

test("contrato: cola de reembolsos y chat exponen amountUsd junto a la referencia Bs", { skip: gated }, async () => {
  await inTx(async (c) => {
    const user = await seedUser(c);
    const f = await seedOrder(c, { userId: user, currency: "USD", lines: ["3.00"], paidBob: "30.00" });
    const refundId = await request(c, f, user);
    const code = (await c.query(`SELECT public_code FROM orders WHERE id = $1`, [f.orderId])).rows[0].public_code;
    const queue = await readRefundQueue(c, { filters: { status: "requested", destination: null, search: code }, limit: 5 });
    assert.deepEqual(queue.items.map((r) => [r.refundId, r.amountUsd, r.amountBob]), [[refundId, "3.00", "30.00"]]);
    const [row] = await listByOrderId(c, f.orderId, { limit: 5, offset: 0 });
    for (const dto of [toChatRequestDTO(row), toChatAdminRequestDTO(row)]) {
      assert.deepEqual(Object.keys(dto.refund ?? {}).sort(), ["amountBob", "amountUsd", "destination", "id", "processedAt", "status"]);
      assert.equal(dto.refund?.amountUsd, "3.00");
    }
  });
});

async function committed<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> {
  const c = await (await pool()).connect();
  try {
    await c.query("BEGIN");
    const out = await fn(c);
    await c.query("COMMIT");
    return out;
  } catch (err) {
    await c.query("ROLLBACK");
    throw err;
  } finally {
    c.release();
  }
}

test("concurrencia: pagos simultáneos y créditos repetidos de recarga y reembolso aplican una vez", { skip: gated }, async () => {
  const db = await pool();
  const methods = (await db.query<{ code: string; is_enabled: boolean }>(
    `SELECT code, is_enabled FROM payment_methods WHERE code IN ('wallet', 'qr_bob')`,
  )).rows;
  const s = await committed(async (c) => {
    const user = await seedUser(c);
    const admin = await seedUser(c, "admin");
    await credit(c, user, "8.00");
    const orders = [];
    for (let i = 0; i < 3; i++) orders.push((await seedOrder(c, { userId: user, currency: "USD", lines: ["5.00"] })).orderId);
    const f = await seedOrder(c, { userId: user, currency: "USD", lines: ["2.00"], paidBob: "20.00" });
    return { user, admin, orders, topupId: await seedTopup(c, user, { status: "review" }), refundId: await request(c, f, user) };
  });
  try {
    const pays = await Promise.allSettled(s.orders.map((id) => committed((c) => pay(c, id, s.user, "5.00"))));
    assert.equal(pays.filter((r) => r.status === "fulfilled").length, 1);
    assert.equal(await balanceUsd(db, s.user), "3.00");

    const topups = await Promise.all([0, 1, 2].map(() => committed((c) => approveTopup(c, { topupId: s.topupId, adminUserId: s.admin }))));
    assert.equal(topups.filter((r) => r.status === "approved").length, 1);
    const refunds = await Promise.allSettled([0, 1, 2].map(() => committed((c) => approve(c, s.refundId, s.admin))));
    assert.equal(refunds.filter((r) => r.status === "fulfilled").length, 1);
    assert.equal(await balanceUsd(db, s.user), "19.37");
  } finally {
    // Global counts in other suites and the 0051 down test need these rows gone.
    await committed(async (c) => {
      const orders = (await c.query<{ id: string }>(`SELECT id FROM orders WHERE user_id = $1`, [s.user])).rows.map((r) => r.id);
      const variants = (await c.query<{ id: string }>(`SELECT DISTINCT variant_id AS id FROM order_items WHERE order_id = ANY($1::uuid[])`, [orders])).rows.map((r) => r.id);
      await c.query(`DELETE FROM jobs WHERE payload->>'refundId' = $1 OR dedup_key = ANY($2::text[]) OR payload->>'orderId' = ANY($3::text[])`, [s.refundId, orders.map((id) => `order.paid:${id}`), orders]);
      await c.query(`ALTER TABLE wallet_ledger DISABLE TRIGGER trg_wallet_ledger_append_only`);
      await c.query(`ALTER TABLE audit_log DISABLE TRIGGER trg_audit_log_append_only`);
      await c.query(`DELETE FROM wallet_ledger WHERE user_id = $1`, [s.user]);
      await c.query(`DELETE FROM audit_log WHERE actor_user_id = ANY($1::uuid[])`, [[s.user, s.admin]]);
      await c.query(`ALTER TABLE wallet_ledger ENABLE TRIGGER trg_wallet_ledger_append_only`);
      await c.query(`ALTER TABLE audit_log ENABLE TRIGGER trg_audit_log_append_only`);
      await c.query(`DELETE FROM wallet_topups WHERE id = $1`, [s.topupId]);
      for (const table of ["refunds", "conversations", "payments", "order_items"]) {
        await c.query(`DELETE FROM ${table} WHERE order_id = ANY($1::uuid[])`, [orders]);
      }
      await c.query(`DELETE FROM orders WHERE id = ANY($1::uuid[])`, [orders]);
      const products = await c.query<{ product_id: string }>(`DELETE FROM product_variants WHERE id = ANY($1::uuid[]) RETURNING product_id`, [variants]);
      await c.query(`DELETE FROM products WHERE id = ANY($1::uuid[])`, [products.rows.map((r) => r.product_id)]);
      await c.query(`DELETE FROM wallets WHERE user_id = $1`, [s.user]);
      await c.query(`DELETE FROM users WHERE id = ANY($1::uuid[])`, [[s.user, s.admin]]);
      for (const m of methods) {
        await c.query(`UPDATE payment_methods SET is_enabled = $2 WHERE code = $1`, [m.code, m.is_enabled]);
      }
    });
  }
});
