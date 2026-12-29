/**
 * T3 — backend de recarga de billetera con Binance SAPI (recarga-billetera-binance
 * S3/S5/S7): creación atómica, refresh idempotente, límites, pool compartido,
 * sync/matching/confirmación, concurrencia y antifraude fail-closed.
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
  ACCESS_NOT_ALLOWED,
  WALLET_TOPUP_DAILY_LIMIT,
  WALLET_TOPUP_INVALID_AMOUNT,
  WALLET_TOPUP_NOT_FOUND,
  WALLET_TOPUP_REVIEW_PENDING,
} from "../../src/lib/errors/codes.ts";
import { BusinessError } from "../../src/lib/errors/problem.ts";
import {
  createWalletTopup,
  getOpenWalletTopupForUser,
  readWalletTopupByToken,
} from "../../src/features/payments/lib/wallet-topup.ts";
import { allocateBinanceSapiTopupCharge } from "../../src/features/payments/lib/binance-sapi-charge.ts";
import {
  BINANCE_SAPI_NOTE_MISMATCH_REASON,
  syncBinanceSapiPayments,
} from "../../src/features/payments/lib/binance-sapi-sync.ts";
import { clearPublishedPaymentQrCache } from "../../src/features/payments/application/published-payment-qr-cache.ts";
import { quoteBaseUsdt } from "../../src/features/payments/domain/wallet-topup.ts";

const SAPI_ENV = {
  BINANCE_SAPI_API_KEY: "test-sapi-key",
  BINANCE_SAPI_API_SECRET: "test-sapi-secret",
};
const FIXED_NOW = new Date("2026-12-23T12:00:00.000Z");
const FIXED_MS = FIXED_NOW.getTime();

const gated = !isHappyPathAvailable();
const testUrl = resolveTestDatabaseUrl();
let pool: Pool | null = null;

async function testPool(): Promise<Pool> {
  if (!testUrl) throw new Error("DATABASE_URL_TEST no configurada");
  if (!pool) {
    await ensureSchemaOnce(testUrl);
    pool = await openHarnessPool(testUrl);
  }
  return pool;
}

after(async () => {
  clearPublishedPaymentQrCache();
  if (pool) await pool.end();
});

/** Adapta pool.connect/query a savepoints de la TX externa del test. */
function savepointPool(c: PoolClient, name = "wallet_topup_test"): {
  connect: () => Promise<PoolClient>;
  query: PoolClient["query"];
} {
  const wrapper = {
    query: (text: string, params?: unknown[]) => {
      if (text === "BEGIN") return c.query(`SAVEPOINT ${name}`);
      if (text === "COMMIT") return c.query(`RELEASE SAVEPOINT ${name}`);
      if (text === "ROLLBACK") return c.query(`ROLLBACK TO SAVEPOINT ${name}`);
      return c.query(text, params);
    },
    release: () => {},
  };
  return {
    connect: async () => wrapper as unknown as PoolClient,
    query: ((text: string, params?: unknown[]) => c.query(text, params)) as PoolClient["query"],
  };
}

function clockAt(ms: number): { now(): Date } {
  return { now: () => new Date(ms) };
}

async function withEnvAsync<T>(
  vars: Record<string, string | undefined>,
  fn: () => Promise<T>,
): Promise<T> {
  const previous = new Map<string, string | undefined>();
  for (const [key, value] of Object.entries(vars)) {
    previous.set(key, process.env[key]);
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  try {
    return await fn();
  } finally {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

function scriptedInts(values: number[]): (maxExclusive: number) => number {
  let i = 0;
  return (maxExclusive: number) => {
    const value = values[i] ?? 0;
    i += 1;
    assert.ok(value >= 0 && value < maxExclusive, `valor ${value} fuera de ${maxExclusive}`);
    return value;
  };
}

async function seedUser(
  c: PoolClient,
  opts?: { createdAt?: Date; balance?: string | null },
): Promise<string> {
  const row = await c.query<{ id: string }>(
    `INSERT INTO users (email, password_hash, role, created_at)
     VALUES ($1, 'x', 'customer', $2::timestamptz)
     RETURNING id`,
    [
      `wt-${randomUUID().slice(0, 8)}@example.com`,
      (opts?.createdAt ?? new Date(FIXED_MS - 48 * 3_600_000)).toISOString(),
    ],
  );
  const userId = row.rows[0]!.id;
  if (opts?.balance !== null) {
    await c.query(
      `INSERT INTO wallets (user_id, balance_usd) VALUES ($1, $2::numeric)`,
      [userId, opts?.balance ?? "0.00"],
    );
  }
  return userId;
}

async function seedRate(c: PoolClient, rate = "6.960000"): Promise<void> {
  await c.query(
    `INSERT INTO exchange_rates (base_currency, quote_currency, rate)
     VALUES ('USD', 'BOB', $1::numeric)`,
    [rate],
  );
}

async function seedPublishedQr(c: PoolClient): Promise<void> {
  await c.query(
    `INSERT INTO payment_methods (code, display_name, currency, is_enabled)
     VALUES ('binance_pay', 'Binance Pay', 'USDT', true)
     ON CONFLICT (code) DO NOTHING`,
  );
  await c.query(
    `UPDATE payment_qr_versions SET status = 'archived', archived_at = now()
      WHERE method_code = 'binance_pay' AND status = 'published'`,
  );
  const admin = await c.query<{ id: string }>(
    `INSERT INTO users (email, password_hash, role)
     VALUES ($1, 'x', 'admin') RETURNING id`,
    [`qr-admin-${randomUUID().slice(0, 8)}@example.com`],
  );
  const max = await c.query<{ v: number }>(
    `SELECT COALESCE(MAX(version), 0)::int AS v
       FROM payment_qr_versions WHERE method_code = 'binance_pay'`,
  );
  const assetKey = `payments/topup-qr-${randomUUID()}`;
  await c.query(
    `INSERT INTO payment_qr_versions
      (method_code, version, status, public_id, format, width, height, bytes, sha256, created_by, published_by, published_at)
     VALUES ('binance_pay', $1, 'published', $2, 'png', 512, 512, 1024, $3, $4, $4, now())`,
    [
      max.rows[0]!.v + 1,
      assetKey,
      createHash("sha256").update(assetKey).digest(),
      admin.rows[0]!.id,
    ],
  );
  clearPublishedPaymentQrCache();
}

async function setupCreateEnv(c: PoolClient, rate = "6.960000"): Promise<void> {
  clearPublishedPaymentQrCache();
  await seedRate(c, rate);
  await seedPublishedQr(c);
}

type CapturedRequest = { url: URL; init: RequestInit | undefined };

function jsonPage(data: unknown[]): Response {
  return new Response(JSON.stringify({ code: "000000", data }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

function makeFetch(
  data: unknown[],
): { fetchImpl: typeof fetch; requests: CapturedRequest[] } {
  const requests: CapturedRequest[] = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    requests.push({ url: new URL(String(input)), init });
    return jsonPage(data);
  }) as typeof fetch;
  return { fetchImpl, requests };
}

function sapiTx(input: {
  transactionId?: string;
  transactionTime: number;
  amount: string;
  note?: string | null;
  currency?: string;
}): Record<string, unknown> {
  return {
    transactionId: input.transactionId ?? `tx-${randomUUID()}`,
    transactionTime: input.transactionTime,
    amount: input.amount,
    currency: input.currency ?? "USDT",
    note: input.note ?? null,
    orderId: null,
    orderType: "PAY",
  };
}

async function resetSyncState(c: PoolClient): Promise<void> {
  await c.query(
    `INSERT INTO binance_sapi_sync_state (id) VALUES (true)
     ON CONFLICT (id) DO NOTHING`,
  );
  await c.query(
    `UPDATE binance_sapi_sync_state
        SET last_success_at = NULL,
            last_attempt_at = NULL,
            window_started_at = NULL,
            calls_in_window = 0,
            retry_after_until = NULL,
            updated_at = now()
      WHERE id = true`,
  );
}

async function createTestTopup(
  c: PoolClient,
  input: {
    userId: string;
    amountBob: string;
    ip?: string | null;
    nowMs?: number;
    nextInt?: (maxExclusive: number) => number;
  },
): Promise<{ status: string; token: string; amountUsdtExpected: string; noteCode: string; topupId: string }> {
  const res = await createWalletTopup({ pool: savepointPool(c) }, {
    userId: input.userId,
    amountBobRaw: input.amountBob,
    ip: input.ip === undefined ? "203.0.113.10" : input.ip,
    correlationId: randomUUID(),
    clock: clockAt(input.nowMs ?? FIXED_MS),
    nextInt: input.nextInt ?? scriptedInts([0, 0, 0, 0, 0, 0, 0, 0]),
  });
  const row = await c.query<{ id: string }>(
    `SELECT id FROM wallet_topups
      WHERE token_hash = $1`,
    [createHash("sha256").update(res.token, "utf8").digest("hex")],
  );
  assert.ok(row.rows[0], "topup debe persistir el hash del token");
  return {
    status: res.topup.status,
    token: res.token,
    amountUsdtExpected: res.topup.amountUsdtExpected,
    noteCode: res.topup.noteCode,
    topupId: row.rows[0]!.id,
  };
}

test(
  "T3: createWalletTopup cotiza ceil, congela QR, audita y el refresh devuelve la MISMA recarga",
  { skip: gated },
  async () => {
    const p = await testPool();
    await withTestTransaction(p, async (c) => {
      await setupCreateEnv(c);
      const userId = await seedUser(c, { balance: null });
      const first = await withEnvAsync({ CLOUDINARY_CLOUD_NAME: "demo-cloud" }, () =>
        createWalletTopup({ pool: savepointPool(c) }, {
          userId,
          amountBobRaw: "100.00",
          ip: "203.0.113.10",
          correlationId: "corr-topup-first",
          clock: clockAt(FIXED_MS),
          nextInt: scriptedInts([41, 0, 0, 0, 0, 0]),
        }),
      );

      assert.equal(first.created, true);
      assert.equal(first.topup.status, "created");
      assert.equal(first.topup.amountBob, "100.00");
      assert.equal(first.topup.baseUsdt, quoteBaseUsdt("100.00", "6.960000"));
      assert.equal(first.topup.baseUsdt, "14.37");
      assert.match(first.topup.amountUsdtExpected, /^14\.37\d{3}$/);
      assert.match(first.topup.noteCode, /^[ABCDEFGHJKMNPQRSTVWXYZ23456789]{5}$/);
      assert.equal(first.topup.fxRateToBob, "6.96");
      assert.equal(first.topup.expiresAt, new Date(FIXED_MS + 15 * 60_000).toISOString());
      assert.equal(first.topup.fixedQr?.version, 1);
      assert.ok(first.topup.fixedQr?.src.startsWith("https://res.cloudinary.com/demo-cloud/"));

      const dbRow = await c.query<{
        status: string;
        raw_confirmation: { mode?: string; qrVersionId?: string };
        token_hash: string;
        amount_usdt_expected: string;
      }>(
        `SELECT status, raw_confirmation, token_hash, amount_usdt_expected::text AS amount_usdt_expected
           FROM wallet_topups WHERE user_id = $1`,
        [userId],
      );
      assert.equal(dbRow.rows.length, 1);
      assert.equal(dbRow.rows[0]!.status, "created");
      assert.equal(dbRow.rows[0]!.raw_confirmation.mode, "fixed_qr");
      assert.equal(
        dbRow.rows[0]!.token_hash,
        createHash("sha256").update(first.token, "utf8").digest("hex"),
        "solo el hash del token se persiste",
      );

      const audit = await c.query<{ action: string; after: Record<string, unknown> }>(
        `SELECT action, after FROM audit_log
          WHERE entity_type = 'wallet_topup' AND action = 'wallet_topup.created'
            AND actor_user_id = $1`,
        [userId],
      );
      assert.equal(audit.rows.length, 1);
      assert.equal(audit.rows[0]!.after.amountBob, "100.00");
      assert.equal(audit.rows[0]!.after.result, "created");

      const read = await readWalletTopupByToken(savepointPool(c), first.token, {
        clock: clockAt(FIXED_MS + 60_000),
      });
      assert.equal(read.status, "created");
      assert.equal(read.noteCode, first.topup.noteCode);

      const refreshed = await createWalletTopup({ pool: savepointPool(c) }, {
        userId,
        amountBobRaw: "50.00",
        ip: "203.0.113.10",
        correlationId: "corr-topup-refresh",
        clock: clockAt(FIXED_MS + 60_000),
        nextInt: scriptedInts([41, 0, 0, 0, 0, 0]),
      });
      assert.equal(refreshed.created, false);
      assert.equal(refreshed.topup.amountBob, "100.00");
      assert.equal(refreshed.topup.amountUsdtExpected, first.topup.amountUsdtExpected);
      assert.equal(refreshed.topup.noteCode, first.topup.noteCode);
      assert.equal(refreshed.topup.expiresAt, first.topup.expiresAt);
      assert.notEqual(refreshed.token, first.token);
      const count = await c.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM wallet_topups WHERE user_id = $1`,
        [userId],
      );
      assert.equal(count.rows[0]!.n, 1);

      await assert.rejects(
        () => readWalletTopupByToken(savepointPool(c), first.token),
        (e: unknown) => e instanceof BusinessError && e.code === WALLET_TOPUP_NOT_FOUND,
      );
      const readNew = await readWalletTopupByToken(savepointPool(c), refreshed.token, {
        clock: clockAt(FIXED_MS + 61_000),
      });
      assert.equal(readNew.noteCode, first.topup.noteCode);
      const open = await getOpenWalletTopupForUser(savepointPool(c), userId, {
        clock: clockAt(FIXED_MS + 61_000),
      });
      assert.equal(open?.status, "created");
    });
  },
);

test(
  "T3: rechazos de creación (monto, tope diario, review abierta, IP bloqueada) no crean fila y auditan",
  { skip: gated },
  async () => {
    const p = await testPool();
    await withTestTransaction(p, async (c) => {
      await setupCreateEnv(c);

      // Monto inválido (fuera de 20..500).
      const userInvalid = await seedUser(c);
      await assert.rejects(
        () =>
          createWalletTopup({ pool: savepointPool(c) }, {
            userId: userInvalid,
            amountBobRaw: "10.00",
            ip: "203.0.113.11",
            clock: clockAt(FIXED_MS),
          }),
        (e: unknown) =>
          e instanceof BusinessError && e.code === WALLET_TOPUP_INVALID_AMOUNT,
      );
      const invalidCount = await c.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM wallet_topups WHERE user_id = $1`,
        [userInvalid],
      );
      assert.equal(invalidCount.rows[0]!.n, 0);
      const invalidAudit = await c.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM audit_log
          WHERE action = 'wallet_topup.rejected' AND actor_user_id = $1
            AND after->>'reason' = $2`,
        [userInvalid, WALLET_TOPUP_INVALID_AMOUNT],
      );
      assert.equal(invalidAudit.rows[0]!.n, 1);
      assert.equal(await getOpenWalletTopupForUser(savepointPool(c), userInvalid), null);

      // Tope diario fijo: 900 usados en 24 h + 200 > 1000.
      const userDaily = await seedUser(c);
      await c.query(
        `INSERT INTO wallet_topups (
           user_id, amount_bob, base_usdt, amount_usdt_expected, fx_rate_to_bob,
           note_code, status, provider_ref, token_hash, confirmed_at, expires_at, created_at
         ) VALUES
           ($1, 500.00, 71.84, 71.84001, 6.960000, 'AAAAA', 'confirmed', $2, $3, $4, $4, $4),
           ($1, 400.00, 57.47, 57.47001, 6.960000, 'AAAAB', 'confirmed', $5, $6, $4, $4, $4)`,
        [
          userDaily,
          `prov-daily-${randomUUID()}`,
          randomUUID(),
          new Date(FIXED_MS - 60 * 60_000).toISOString(),
          `prov-daily-${randomUUID()}`,
          randomUUID(),
        ],
      );
      await assert.rejects(
        () =>
          createWalletTopup({ pool: savepointPool(c) }, {
            userId: userDaily,
            amountBobRaw: "200.00",
            ip: "203.0.113.12",
            clock: clockAt(FIXED_MS),
          }),
        (e: unknown) =>
          e instanceof BusinessError && e.code === WALLET_TOPUP_DAILY_LIMIT,
      );
      const dailyAudit = await c.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM audit_log
          WHERE action = 'wallet_topup.rejected' AND actor_user_id = $1
            AND after->>'reason' = $2`,
        [userDaily, WALLET_TOPUP_DAILY_LIMIT],
      );
      assert.equal(dailyAudit.rows[0]!.n, 1);

      // Recarga abierta en review: no se puede crear otra hasta resolver.
      const userReview = await seedUser(c);
      await c.query(
        `INSERT INTO wallet_topups (
           user_id, amount_bob, base_usdt, amount_usdt_expected, fx_rate_to_bob,
           note_code, status, review_reason, token_hash, expires_at, created_at
         ) VALUES ($1, 100.00, 14.37, 14.37001, 6.960000, 'AAAAA', 'review', 'NEW_ACCOUNT_OR_EMAIL', $2, $3, $3)`,
        [userReview, randomUUID(), new Date(FIXED_MS + 60_000).toISOString()],
      );
      await assert.rejects(
        () =>
          createWalletTopup({ pool: savepointPool(c) }, {
            userId: userReview,
            amountBobRaw: "100.00",
            ip: "203.0.113.13",
            clock: clockAt(FIXED_MS),
          }),
        (e: unknown) =>
          e instanceof BusinessError && e.code === WALLET_TOPUP_REVIEW_PENDING,
      );

      // IP bloqueada con control de borde activo → rechazo sin fila.
      const userIp = await seedUser(c);
      await c.query(`UPDATE fraud_settings SET block_ip_enabled = true WHERE id = true`);
      await c.query(`INSERT INTO antifraud_blocked_ips (ip) VALUES ('203.0.113.99')`);
      await assert.rejects(
        () =>
          createWalletTopup({ pool: savepointPool(c) }, {
            userId: userIp,
            amountBobRaw: "100.00",
            ip: "203.0.113.99",
            clock: clockAt(FIXED_MS),
          }),
        (e: unknown) => e instanceof BusinessError && e.code === ACCESS_NOT_ALLOWED,
      );
      const ipCount = await c.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM wallet_topups WHERE user_id = $1`,
        [userIp],
      );
      assert.equal(ipCount.rows[0]!.n, 0);
    });
  },
);

test(
  "T3: pool compartido con pagos binance_pay (no repite monto ni código)",
  { skip: gated },
  async () => {
    const p = await testPool();
    await withTestTransaction(p, async (c) => {
      await setupCreateEnv(c);
      const userId = await seedUser(c);
      const topup = await createTestTopup(c, {
        userId,
        amountBob: "100.00",
        nextInt: scriptedInts([41, 0, 0, 0, 0, 0]),
      });
      assert.match(topup.amountUsdtExpected, /^14\.37042$/);
      assert.equal(topup.noteCode, "AAAAA");

      // Un topup activo bloquea el mismo monto/código al pool de pagos.
      const order = await c.query<{ id: string }>(
        `INSERT INTO orders (
           user_id, buyer_type, access_token_hash, status, currency,
           subtotal, discount_total, total, expires_at, price_audience, fx_rate_to_bob
         ) VALUES ($1, 'customer', $2, 'pending_payment', 'USD',
           14.37, 0, 14.37, now() + interval '20 minutes', 'client', 6.960000)
         RETURNING id`,
        [userId, createHash("sha256").update(randomUUID()).digest()],
      );
      const payment = await c.query<{ id: string }>(
        `INSERT INTO payments (
           order_id, method_code, status, currency, amount_expected, amount_bob, expires_at
         ) VALUES ($1, 'binance_pay', 'pending', 'USD', 14.37, 100.00, now() + interval '15 minutes')
         RETURNING id`,
        [order.rows[0]!.id],
      );
      const { allocateBinanceSapiCharge } = await import(
        "../../src/features/payments/lib/binance-sapi-charge.ts"
      );
      const allocated = await allocateBinanceSapiCharge(c, {
        paymentId: payment.rows[0]!.id,
        baseAmount: "14.37",
        nextInt: scriptedInts([41, 2, 2, 2, 2, 2, 2, 2, 2, 2, 3]),
      });
      assert.notEqual(allocated.amountExpected, "14.37042");
      assert.equal(allocated.amountExpected, "14.37043");
      assert.notEqual(allocated.noteCode, "AAAAA");

      // Un pago creado hace <24 h también bloquea el monto/código del topup.
      await c.query(
        `UPDATE payments SET status = 'failed', amount_expected = 25.00042, note_code = 'BBBBB',
                             created_at = now() - interval '1 hour'
           WHERE id = $1`,
        [payment.rows[0]!.id],
      );
      const allocatedTopup = await allocateBinanceSapiTopupCharge(c, {
        baseAmount: "25.00",
        nextInt: scriptedInts([41, 2, 2, 2, 2, 2]),
      });
      assert.equal(allocatedTopup.amountExpected, "25.00043");
      assert.notEqual(allocatedTopup.noteCode, "AAAAA");
      assert.notEqual(allocatedTopup.noteCode, "BBBBB");
    });
  },
);

test(
  "T3: sync SAPI acredita topup normal (ledger topup_credit) y replay no duplica",
  { skip: gated },
  async () => {
    const p = await testPool();
    await withTestTransaction(p, async (c) => {
      await setupCreateEnv(c);
      const userId = await seedUser(c, { balance: null });
      const topup = await createTestTopup(c, {
        userId,
        amountBob: "100.00",
        nextInt: scriptedInts([41, 0, 0, 0, 0, 0]),
      });
      await resetSyncState(c);
      const txId = `tx-topup-${randomUUID()}`;
      const txTime = FIXED_MS + 60_000;
      const feed = makeFetch([
        sapiTx({
          transactionId: txId,
          transactionTime: txTime,
          amount: topup.amountUsdtExpected,
          note: topup.noteCode,
        }),
      ]);
      const first = await syncBinanceSapiPayments({
        pool: savepointPool(c, "sapi_topup_ok"),
        env: SAPI_ENV,
        manual: true,
        clock: clockAt(FIXED_MS + 2 * 60_000),
        fetchImpl: feed.fetchImpl,
      });
      assert.equal(first.result, "synced");
      assert.equal(first.confirmed, 1);

      const row = await c.query<{
        status: string;
        provider_ref: string | null;
        confirmed_at: Date | null;
      }>(
        `SELECT status, provider_ref, confirmed_at FROM wallet_topups WHERE id = $1`,
        [topup.topupId],
      );
      assert.equal(row.rows[0]!.status, "confirmed");
      assert.equal(row.rows[0]!.provider_ref, txId);
      assert.ok(row.rows[0]!.confirmed_at);

      const wallet = await c.query<{ balance: string }>(
        `SELECT balance_usd::text AS balance FROM wallets WHERE user_id = $1`,
        [userId],
      );
      assert.equal(wallet.rows[0]!.balance, "14.37");
      const ledger = await c.query<{
        entry_type: string;
        amount: string;
        balance_after: string;
        topup_id: string;
        idempotency_key: string;
      }>(
        `SELECT entry_type, amount_usd::text AS amount, balance_after_usd::text AS balance_after,
                topup_id, idempotency_key
           FROM wallet_ledger WHERE topup_id = $1`,
        [topup.topupId],
      );
      assert.equal(ledger.rows.length, 1);
      assert.equal(ledger.rows[0]!.entry_type, "topup_credit");
      assert.equal(ledger.rows[0]!.amount, "14.37");
      assert.equal(ledger.rows[0]!.balance_after, "14.37");
      assert.equal(ledger.rows[0]!.idempotency_key, `topup:${topup.topupId}`);

      const audit = await c.query<{ action: string }>(
        `SELECT action FROM audit_log
          WHERE entity_type = 'wallet_topup' AND entity_id = $1 AND action = 'wallet_topup.confirmed'`,
        [topup.topupId],
      );
      assert.equal(audit.rows.length, 1);

      // Replay: la misma transacción no acredita de nuevo.
      const replay = await syncBinanceSapiPayments({
        pool: savepointPool(c, "sapi_topup_replay"),
        env: SAPI_ENV,
        manual: true,
        clock: clockAt(FIXED_MS + 3 * 60_000),
        fetchImpl: feed.fetchImpl,
      });
      assert.equal(replay.result, "synced");
      assert.equal(replay.confirmed, 0);
      const ledgerAfter = await c.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM wallet_ledger WHERE topup_id = $1`,
        [topup.topupId],
      );
      assert.equal(ledgerAfter.rows[0]!.n, 1);
      const walletAfter = await c.query<{ balance: string }>(
        `SELECT balance_usd::text AS balance FROM wallets WHERE user_id = $1`,
        [userId],
      );
      assert.equal(walletAfter.rows[0]!.balance, "14.37");
    });
  },
);

test(
  "T3: sync tardío acredita late_confirmed; mismatch de nota no acredita y monto distinto se ignora",
  { skip: gated },
  async () => {
    const p = await testPool();
    await withTestTransaction(p, async (c) => {
      // Tardío: tx posterior a expires_at (15 min) y dentro de 24 h.
      await resetSyncState(c);
      await setupCreateEnv(c);
      const lateUser = await seedUser(c, { balance: null });
      const lateTopup = await createTestTopup(c, {
        userId: lateUser,
        amountBob: "60.00",
      });
      const lateTxTime = FIXED_MS + 20 * 60_000;
      const lateFeed = makeFetch([
        sapiTx({
          transactionId: `tx-late-${randomUUID()}`,
          transactionTime: lateTxTime,
          amount: lateTopup.amountUsdtExpected,
          note: lateTopup.noteCode,
        }),
      ]);
      const lateResult = await syncBinanceSapiPayments({
        pool: savepointPool(c, "sapi_late"),
        env: SAPI_ENV,
        manual: true,
        clock: clockAt(lateTxTime + 60_000),
        fetchImpl: lateFeed.fetchImpl,
      });
      assert.equal(lateResult.result, "synced");
      assert.equal(lateResult.lateConfirmed, 1);
      const lateRow = await c.query<{ status: string }>(
        `SELECT status FROM wallet_topups WHERE id = $1`,
        [lateTopup.topupId],
      );
      assert.equal(lateRow.rows[0]!.status, "late_confirmed");
      const lateBalance = await c.query<{ balance: string }>(
        `SELECT balance_usd::text AS balance FROM wallets WHERE user_id = $1`,
        [lateUser],
      );
      assert.equal(lateBalance.rows[0]!.balance, "8.63");

      // Nota no coincide → mismatch sin crédito.
      await resetSyncState(c);
      const mismatchUser = await seedUser(c, { balance: "0.00" });
      const mismatchTopup = await createTestTopup(c, {
        userId: mismatchUser,
        amountBob: "80.00",
        nowMs: FIXED_MS + 2 * 60 * 60_000,
        nextInt: scriptedInts([41, 2, 2, 2, 2, 2]),
      });
      const mismatchTxId = `tx-mismatch-${randomUUID()}`;
      const mismatchFeed = makeFetch([
        sapiTx({
          transactionId: mismatchTxId,
          transactionTime: FIXED_MS + 2 * 60 * 60_000 + 60_000,
          amount: mismatchTopup.amountUsdtExpected,
          note: "ZZZZZ",
        }),
      ]);
      const mismatchResult = await syncBinanceSapiPayments({
        pool: savepointPool(c, "sapi_mismatch"),
        env: SAPI_ENV,
        manual: true,
        clock: clockAt(FIXED_MS + 2 * 60 * 60_000 + 2 * 60_000),
        fetchImpl: mismatchFeed.fetchImpl,
      });
      assert.equal(mismatchResult.mismatched, 1);
      const mismatchRow = await c.query<{
        status: string;
        failure_reason: string | null;
        provider_ref: string | null;
      }>(
        `SELECT status, failure_reason, provider_ref FROM wallet_topups WHERE id = $1`,
        [mismatchTopup.topupId],
      );
      assert.equal(mismatchRow.rows[0]!.status, "mismatch");
      assert.equal(mismatchRow.rows[0]!.failure_reason, BINANCE_SAPI_NOTE_MISMATCH_REASON);
      assert.equal(mismatchRow.rows[0]!.provider_ref, mismatchTxId);
      const mismatchLedger = await c.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM wallet_ledger WHERE topup_id = $1`,
        [mismatchTopup.topupId],
      );
      assert.equal(mismatchLedger.rows[0]!.n, 0);
      const mismatchBalance = await c.query<{ balance: string }>(
        `SELECT balance_usd::text AS balance FROM wallets WHERE user_id = $1`,
        [mismatchUser],
      );
      assert.equal(mismatchBalance.rows[0]!.balance, "0.00");

      // Monto distinto (sin candidato) se ignora.
      await resetSyncState(c);
      const otherUser = await seedUser(c, { balance: "0.00" });
      const otherTopup = await createTestTopup(c, {
        userId: otherUser,
        amountBob: "70.00",
        nowMs: FIXED_MS + 3 * 60 * 60_000,
        nextInt: scriptedInts([41, 3, 3, 3, 3, 3]),
      });
      const otherFeed = makeFetch([
        sapiTx({
          transactionId: `tx-other-${randomUUID()}`,
          transactionTime: FIXED_MS + 3 * 60 * 60_000 + 60_000,
          amount: "1.23456",
          note: otherTopup.noteCode,
        }),
      ]);
      const otherResult = await syncBinanceSapiPayments({
        pool: savepointPool(c, "sapi_other"),
        env: SAPI_ENV,
        manual: true,
        clock: clockAt(FIXED_MS + 3 * 60 * 60_000 + 2 * 60_000),
        fetchImpl: otherFeed.fetchImpl,
      });
      assert.equal(otherResult.confirmed, 0);
      assert.equal(otherResult.skipped, 1);
      const otherRow = await c.query<{ status: string }>(
        `SELECT status FROM wallet_topups WHERE id = $1`,
        [otherTopup.topupId],
      );
      assert.equal(otherRow.rows[0]!.status, "created");
    });
  },
);

test(
  "T3: sync tardío de recarga vencida con riesgo va a review sin acreditar",
  { skip: gated },
  async () => {
    const p = await testPool();
    await withTestTransaction(p, async (c) => {
      await setupCreateEnv(c);
      // Cuenta de 2 h + Bs 250 → regla fija de review; la fila ya está vencida por TTL.
      const user = await seedUser(c, {
        createdAt: new Date(FIXED_MS - 2 * 3_600_000),
        balance: "0.00",
      });
      const topup = await createTestTopup(c, { userId: user, amountBob: "250.00" });
      await c.query(`UPDATE wallet_topups SET status = 'expired' WHERE id = $1`, [
        topup.topupId,
      ]);
      await resetSyncState(c);

      const txTime = FIXED_MS + 20 * 60_000;
      const txId = `tx-late-review-${randomUUID()}`;
      const feed = makeFetch([
        sapiTx({
          transactionId: txId,
          transactionTime: txTime,
          amount: topup.amountUsdtExpected,
          note: topup.noteCode,
        }),
      ]);
      const result = await syncBinanceSapiPayments({
        pool: savepointPool(c, "sapi_late_review"),
        env: SAPI_ENV,
        manual: true,
        clock: clockAt(txTime + 60_000),
        fetchImpl: feed.fetchImpl,
      });
      assert.equal(result.result, "synced");
      assert.equal(result.confirmed, 0);
      assert.equal(result.lateConfirmed, 0);

      const row = await c.query<{
        status: string;
        review_reason: string | null;
        provider_ref: string | null;
      }>(
        `SELECT status, review_reason, provider_ref FROM wallet_topups WHERE id = $1`,
        [topup.topupId],
      );
      assert.equal(row.rows[0]!.status, "review");
      assert.match(row.rows[0]!.review_reason ?? "", /NEW_ACCOUNT_OR_EMAIL/);
      assert.equal(row.rows[0]!.provider_ref, txId);

      const ledger = await c.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM wallet_ledger WHERE topup_id = $1`,
        [topup.topupId],
      );
      assert.equal(ledger.rows[0]!.n, 0);
      const wallet = await c.query<{ balance: string }>(
        `SELECT balance_usd::text AS balance FROM wallets WHERE user_id = $1`,
        [user],
      );
      assert.equal(wallet.rows[0]!.balance, "0.00");

      const audit = await c.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM audit_log
          WHERE action = 'wallet_topup.review' AND entity_id = $1`,
        [topup.topupId],
      );
      assert.equal(audit.rows[0]!.n, 1);
    });
  },
);

test(
  "T3: transactionId ya usado en payments se ignora para recargas",
  { skip: gated },
  async () => {
    const p = await testPool();
    await withTestTransaction(p, async (c) => {
      await setupCreateEnv(c);
      const userId = await seedUser(c, { balance: null });
      const topup = await createTestTopup(c, { userId, amountBob: "50.00" });
      const txId = `tx-used-${randomUUID()}`;
      const order = await c.query<{ id: string }>(
        `INSERT INTO orders (
           user_id, buyer_type, access_token_hash, status, currency,
           subtotal, discount_total, total, expires_at, price_audience, fx_rate_to_bob
         ) VALUES ($1, 'customer', $2, 'pending_payment', 'USD',
           10.00, 0, 10.00, now() + interval '20 minutes', 'client', 6.960000)
         RETURNING id`,
        [userId, createHash("sha256").update(randomUUID()).digest()],
      );
      await c.query(
        `INSERT INTO payments (
           order_id, method_code, status, currency, amount_expected, amount_bob,
           provider_ref, note_code, expires_at
         ) VALUES ($1, 'binance_pay', 'pending', 'USD', 10.00, 69.60, $2, 'PPPPP',
                   now() + interval '15 minutes')`,
        [order.rows[0]!.id, txId],
      );
      await resetSyncState(c);
      const feed = makeFetch([
        sapiTx({
          transactionId: txId,
          transactionTime: FIXED_MS + 60_000,
          amount: topup.amountUsdtExpected,
          note: topup.noteCode,
        }),
      ]);
      const result = await syncBinanceSapiPayments({
        pool: savepointPool(c, "sapi_used"),
        env: SAPI_ENV,
        manual: true,
        clock: clockAt(FIXED_MS + 2 * 60_000),
        fetchImpl: feed.fetchImpl,
      });
      assert.equal(result.confirmed, 0);
      assert.equal(result.skipped, 1);
      const row = await c.query<{ status: string; provider_ref: string | null }>(
        `SELECT status, provider_ref FROM wallet_topups WHERE id = $1`,
        [topup.topupId],
      );
      assert.equal(row.rows[0]!.status, "created");
      assert.equal(row.rows[0]!.provider_ref, null);
      const ledger = await c.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM wallet_ledger WHERE topup_id = $1`,
        [topup.topupId],
      );
      assert.equal(ledger.rows[0]!.n, 0);
    });
  },
);

test(
  "T3: antifraude de recargas — cuenta nueva + monto alto, ráfaga, IP bloqueada y fail-closed",
  { skip: gated },
  async () => {
    const p = await testPool();
    await withTestTransaction(p, async (c) => {
      await setupCreateEnv(c);

      // (b) cuenta nueva + monto >= Bs 250 → review sin acreditar.
      const newUser = await seedUser(c, {
        createdAt: new Date(FIXED_MS - 2 * 3_600_000),
        balance: "0.00",
      });
      const newTopup = await createTestTopup(c, { userId: newUser, amountBob: "250.00" });
      await resetSyncState(c);
      const newFeed = makeFetch([
        sapiTx({
          transactionId: `tx-new-${randomUUID()}`,
          transactionTime: FIXED_MS + 60_000,
          amount: newTopup.amountUsdtExpected,
          note: newTopup.noteCode,
        }),
      ]);
      await syncBinanceSapiPayments({
        pool: savepointPool(c, "sapi_newacc"),
        env: SAPI_ENV,
        manual: true,
        clock: clockAt(FIXED_MS + 2 * 60_000),
        fetchImpl: newFeed.fetchImpl,
      });
      const reviewRow = await c.query<{
        status: string;
        review_reason: string | null;
        provider_ref: string | null;
      }>(
        `SELECT status, review_reason, provider_ref FROM wallet_topups WHERE id = $1`,
        [newTopup.topupId],
      );
      assert.equal(reviewRow.rows[0]!.status, "review");
      assert.match(reviewRow.rows[0]!.review_reason ?? "", /NEW_ACCOUNT_OR_EMAIL/);
      assert.ok(reviewRow.rows[0]!.provider_ref);
      const newLedger = await c.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM wallet_ledger WHERE topup_id = $1`,
        [newTopup.topupId],
      );
      assert.equal(newLedger.rows[0]!.n, 0);
      const newBalance = await c.query<{ balance: string }>(
        `SELECT balance_usd::text AS balance FROM wallets WHERE user_id = $1`,
        [newUser],
      );
      assert.equal(newBalance.rows[0]!.balance, "0.00");

      // (a) 3.ª recarga creada en 1 h → review BURST_ORDERS.
      const burstUser = await seedUser(c, {
        createdAt: new Date(FIXED_MS - 72 * 3_600_000),
        balance: "0.00",
      });
      const baseMs = FIXED_MS + 4 * 3_600_000;
      for (let i = 0; i < 2; i += 1) {
        await c.query(
          `INSERT INTO wallet_topups (
             user_id, amount_bob, base_usdt, amount_usdt_expected, fx_rate_to_bob,
             note_code, status, provider_ref, token_hash, confirmed_at, expires_at, created_at
           ) VALUES ($1, 40.00, 5.75, $2::numeric, 6.960000, $3, 'confirmed', $4, $5, $6, $6, $6)`,
          [
            burstUser,
            `5.7500${i + 1}`,
            i === 0 ? "BCDEF" : "GHJKM",
            `prov-burst-${i}-${randomUUID()}`,
            randomUUID(),
            new Date(baseMs - 10 * 60_000).toISOString(),
          ],
        );
      }
      const burstTopup = await createTestTopup(c, {
        userId: burstUser,
        amountBob: "30.00",
        nowMs: baseMs,
        nextInt: scriptedInts([41, 2, 2, 2, 2, 2]),
      });
      await resetSyncState(c);
      const burstFeed = makeFetch([
        sapiTx({
          transactionId: `tx-burst-${randomUUID()}`,
          transactionTime: baseMs + 60_000,
          amount: burstTopup.amountUsdtExpected,
          note: burstTopup.noteCode,
        }),
      ]);
      await syncBinanceSapiPayments({
        pool: savepointPool(c, "sapi_burst"),
        env: SAPI_ENV,
        manual: true,
        clock: clockAt(baseMs + 2 * 60_000),
        fetchImpl: burstFeed.fetchImpl,
      });
      const burstRow = await c.query<{ status: string; review_reason: string | null }>(
        `SELECT status, review_reason FROM wallet_topups WHERE id = $1`,
        [burstTopup.topupId],
      );
      assert.equal(burstRow.rows[0]!.status, "review");
      assert.match(burstRow.rows[0]!.review_reason ?? "", /BURST_ORDERS/);

      // (d) IP en lista de bloqueo con control de borde apagado → review en el pago.
      const ipUser = await seedUser(c, {
        createdAt: new Date(FIXED_MS - 72 * 3_600_000),
        balance: "0.00",
      });
      await c.query(`UPDATE fraud_settings SET block_ip_enabled = false WHERE id = true`);
      await c.query(`INSERT INTO antifraud_blocked_ips (ip) VALUES ('203.0.113.88')`);
      const ipTopup = await createTestTopup(c, {
        userId: ipUser,
        amountBob: "40.00",
        ip: "203.0.113.88",
        nowMs: FIXED_MS + 5 * 3_600_000,
        nextInt: scriptedInts([41, 3, 3, 3, 3, 3]),
      });
      await resetSyncState(c);
      const ipFeed = makeFetch([
        sapiTx({
          transactionId: `tx-ip-${randomUUID()}`,
          transactionTime: FIXED_MS + 5 * 3_600_000 + 60_000,
          amount: ipTopup.amountUsdtExpected,
          note: ipTopup.noteCode,
        }),
      ]);
      await syncBinanceSapiPayments({
        pool: savepointPool(c, "sapi_ipblocked"),
        env: SAPI_ENV,
        manual: true,
        clock: clockAt(FIXED_MS + 5 * 3_600_000 + 2 * 60_000),
        fetchImpl: ipFeed.fetchImpl,
      });
      const ipRow = await c.query<{ status: string; review_reason: string | null }>(
        `SELECT status, review_reason FROM wallet_topups WHERE id = $1`,
        [ipTopup.topupId],
      );
      assert.equal(ipRow.rows[0]!.status, "review");
      assert.match(ipRow.rows[0]!.review_reason ?? "", /IP_BLOCKED/);

      // Fail-closed: settings ausente al confirmar → review ASSESSMENT_FAILED.
      const failUser = await seedUser(c, {
        createdAt: new Date(FIXED_MS - 72 * 3_600_000),
        balance: "0.00",
      });
      const failTopup = await createTestTopup(c, {
        userId: failUser,
        amountBob: "40.00",
        nowMs: FIXED_MS + 6 * 3_600_000,
        nextInt: scriptedInts([41, 4, 4, 4, 4, 4]),
      });
      await c.query(`DELETE FROM fraud_settings`);
      await resetSyncState(c);
      const failFeed = makeFetch([
        sapiTx({
          transactionId: `tx-fail-${randomUUID()}`,
          transactionTime: FIXED_MS + 6 * 3_600_000 + 60_000,
          amount: failTopup.amountUsdtExpected,
          note: failTopup.noteCode,
        }),
      ]);
      await syncBinanceSapiPayments({
        pool: savepointPool(c, "sapi_failclosed"),
        env: SAPI_ENV,
        manual: true,
        clock: clockAt(FIXED_MS + 6 * 3_600_000 + 2 * 60_000),
        fetchImpl: failFeed.fetchImpl,
      });
      const failRow = await c.query<{ status: string; review_reason: string | null }>(
        `SELECT status, review_reason FROM wallet_topups WHERE id = $1`,
        [failTopup.topupId],
      );
      assert.equal(failRow.rows[0]!.status, "review");
      assert.match(failRow.rows[0]!.review_reason ?? "", /ASSESSMENT_FAILED/);
    });
  },
);

test(
  "T3: dos corridas SAPI concurrentes → 1 solo crédito y 1 solo asiento",
  { skip: gated },
  async () => {
    const p = await testPool();
    const setup = await p.connect();
    let userId = "";
    let topupId = "";
    try {
      await setup.query("BEGIN");
      const user = await setup.query<{ id: string }>(
        `INSERT INTO users (email, password_hash, role, created_at)
         VALUES ($1, 'x', 'customer', now() - interval '72 hours')
         RETURNING id`,
        [`conc-${randomUUID().slice(0, 8)}@example.com`],
      );
      userId = user.rows[0]!.id;
      await setup.query(`INSERT INTO wallets (user_id, balance_usd) VALUES ($1, 0)`, [userId]);
      const amount = "55.00042";
      const nowMs = Date.now();
      const inserted = await setup.query<{ id: string }>(
        `INSERT INTO wallet_topups (
           user_id, amount_bob, base_usdt, amount_usdt_expected, fx_rate_to_bob,
           note_code, status, token_hash, expires_at, created_at
         ) VALUES ($1, 50.00, 7.18, $2::numeric, 6.960000, 'ABCDE', 'pending', $3, $4, $5)
         RETURNING id`,
        [
          userId,
          amount,
          randomUUID(),
          new Date(nowMs + 15 * 60_000).toISOString(),
          new Date(nowMs).toISOString(),
        ],
      );
      topupId = inserted.rows[0]!.id;
      await setup.query(
        `INSERT INTO binance_sapi_sync_state (id) VALUES (true)
         ON CONFLICT (id) DO NOTHING`,
      );
      await setup.query(
        `UPDATE binance_sapi_sync_state
            SET last_success_at = NULL, last_attempt_at = NULL, window_started_at = NULL,
                calls_in_window = 0, retry_after_until = NULL, updated_at = now()
          WHERE id = true`,
      );
      await setup.query("COMMIT");
    } catch (err) {
      await setup.query("ROLLBACK").catch(() => {});
      throw err;
    } finally {
      setup.release();
    }

    try {
      const txTime = Date.now() + 5_000;
      const txId = `tx-conc-${randomUUID()}`;
      const feed = makeFetch([
        sapiTx({
          transactionId: txId,
          transactionTime: txTime,
          amount: "55.00042",
          note: "ABCDE",
        }),
      ]);
      const run = () =>
        syncBinanceSapiPayments({
          pool: p,
          env: SAPI_ENV,
          manual: true,
          clock: { now: () => new Date(txTime + 5_000) },
          fetchImpl: feed.fetchImpl,
        });
      const [a, b] = await Promise.all([run(), run()]);
      const totalConfirmed = [a, b].reduce((sum, r) => sum + r.confirmed, 0);
      assert.equal(totalConfirmed, 1, "exactamente un crédito");

      const ledger = await p.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM wallet_ledger WHERE topup_id = $1`,
        [topupId],
      );
      assert.equal(ledger.rows[0]!.n, 1);
      const wallet = await p.query<{ balance: string }>(
        `SELECT balance_usd::text AS balance FROM wallets WHERE user_id = $1`,
        [userId],
      );
      assert.equal(wallet.rows[0]!.balance, "7.18");
      const topup = await p.query<{ status: string }>(
        `SELECT status FROM wallet_topups WHERE id = $1`,
        [topupId],
      );
      assert.equal(topup.rows[0]!.status, "confirmed");
    } finally {
      await p.query(
        `UPDATE binance_sapi_sync_state
            SET last_success_at = NULL, last_attempt_at = NULL, window_started_at = NULL,
                calls_in_window = 0, retry_after_until = NULL, updated_at = now()
          WHERE id = true`,
      );
      if (userId) {
        await p.query(
          `ALTER TABLE wallet_ledger DISABLE TRIGGER trg_wallet_ledger_append_only`,
        );
        await p.query(`ALTER TABLE audit_log DISABLE TRIGGER trg_audit_log_append_only`);
        try {
          await p.query(`DELETE FROM audit_log WHERE actor_user_id = $1`, [userId]);
          await p.query(`DELETE FROM wallet_ledger WHERE user_id = $1`, [userId]);
        } finally {
          await p.query(
            `ALTER TABLE wallet_ledger ENABLE TRIGGER trg_wallet_ledger_append_only`,
          );
          await p.query(`ALTER TABLE audit_log ENABLE TRIGGER trg_audit_log_append_only`);
        }
        await p.query(`DELETE FROM wallet_topups WHERE user_id = $1`, [userId]);
        await p.query(`DELETE FROM wallets WHERE user_id = $1`, [userId]);
        await p.query(`DELETE FROM users WHERE id = $1`, [userId]);
      }
    }
  },
);
