/**
 * S6/S7 — sincronización SAPI (`GET /sapi/v1/pay/transactions`): ventana de
 * búsqueda, paginación, matching exacto + note, mismatch, idempotencia de
 * replay, cooldowns, Retry-After, límite de 55 llamadas/min, pago tardío y
 * coalescing por advisory lock.
 */
import assert from "node:assert/strict";
import { after, test } from "node:test";
import type { Pool, PoolClient } from "pg";
import {
  ensureSchemaOnce,
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
  withTestTransaction,
} from "../../scripts/pg-test-harness.mjs";
import { generateOpaqueToken } from "../../src/lib/tokens/opaque-token.ts";
import {
  BINANCE_SAPI_INITIAL_LOOKBACK_MS,
  BINANCE_SAPI_NOTE_MISMATCH_REASON,
  BINANCE_SAPI_OVERLAP_MS,
  syncBinanceSapiPayments,
} from "../../src/features/payments/lib/binance-sapi-sync.ts";
import { signBinanceSapiQuery } from "../../src/features/payments/lib/binance-sapi-client.ts";

const SAPI_LOCK_KEY = 424_050_001;
const SAPI_ENV = {
  BINANCE_SAPI_API_KEY: "test-sapi-key",
  BINANCE_SAPI_API_SECRET: "test-sapi-secret",
};
const FIXED_NOW = new Date("2026-12-22T20:00:00.000Z");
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
  if (pool) await pool.end();
});

/** Mapea BEGIN/COMMIT/ROLLBACK a savepoints de la TX externa del test. */
function savepointPool(c: PoolClient): { connect: () => Promise<PoolClient> } {
  const wrapper = {
    query: (text: string, params?: unknown[]) => {
      if (text === "BEGIN") return c.query("SAVEPOINT sapi_sync");
      if (text === "COMMIT") return c.query("RELEASE SAVEPOINT sapi_sync");
      if (text === "ROLLBACK") return c.query("ROLLBACK TO SAVEPOINT sapi_sync");
      return c.query(text, params);
    },
    release: () => {},
  };
  return { connect: async () => wrapper as unknown as PoolClient };
}

async function resetSyncState(
  c: PoolClient,
  overrides?: Partial<{
    last_success_at: Date | null;
    last_attempt_at: Date | null;
    window_started_at: Date | null;
    calls_in_window: number;
    retry_after_until: Date | null;
  }>,
): Promise<void> {
  await c.query(
    `INSERT INTO binance_sapi_sync_state (id) VALUES (true)
     ON CONFLICT (id) DO NOTHING`,
  );
  await c.query(
    `UPDATE binance_sapi_sync_state
        SET last_success_at = $1,
            last_attempt_at = $2,
            window_started_at = $3,
            calls_in_window = $4,
            retry_after_until = $5,
            updated_at = now()
      WHERE id = true`,
    [
      overrides?.last_success_at ?? null,
      overrides?.last_attempt_at ?? null,
      overrides?.window_started_at ?? null,
      overrides?.calls_in_window ?? 0,
      overrides?.retry_after_until ?? null,
    ],
  );
}

async function seedPendingPayment(
  c: PoolClient,
  opts: {
    amount: string;
    note: string;
    createdAt?: Date;
    orderExpiresAt?: Date;
    orderCreatedAt?: Date;
  },
): Promise<{ orderId: string; paymentId: string }> {
  const { hash } = generateOpaqueToken();
  const orderCreatedAt = opts.orderCreatedAt ?? FIXED_NOW;
  const orderExpiresAt = opts.orderExpiresAt ?? new Date(FIXED_MS + 15 * 60_000);
  const order = await c.query<{ id: string }>(
    `INSERT INTO orders (
       user_id, guest_email, buyer_type, access_token_hash, status,
       currency, subtotal, discount_total, total, expires_at, created_ip,
       price_audience, fx_rate_to_bob, created_at, updated_at
     ) VALUES (
       NULL, 'guest@test.local', 'guest', $1, 'pending_payment',
       'USD', $2::numeric, 0, $2::numeric, $3::timestamptz, NULL,
       'client', 6.960000, $4::timestamptz, $4::timestamptz
     ) RETURNING id`,
    [hash, opts.amount, orderExpiresAt.toISOString(), orderCreatedAt.toISOString()],
  );
  const orderId = order.rows[0]!.id;
  const payment = await c.query<{ id: string }>(
    `INSERT INTO payments (
       order_id, method_code, status, currency, amount_expected, amount_bob,
       note_code, expires_at, created_at, updated_at
     ) VALUES (
       $1, 'binance_pay', 'pending', 'USD', $2::numeric, 69.60,
       $3, $4::timestamptz, $5::timestamptz, $5::timestamptz
     ) RETURNING id`,
    [
      orderId,
      opts.amount,
      opts.note,
      orderExpiresAt.toISOString(),
      (opts.createdAt ?? FIXED_NOW).toISOString(),
    ],
  );
  return { orderId, paymentId: payment.rows[0]!.id };
}

type CapturedRequest = {
  url: URL;
  init: RequestInit | undefined;
};

function jsonPage(data: unknown[]): Response {
  return new Response(JSON.stringify({ code: "000000", data }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

function dummyTransaction(i: number, time: number): Record<string, unknown> {
  return {
    transactionId: `dummy-${i}`,
    transactionTime: time,
    amount: "1.00000",
    currency: "USDT",
    note: null,
    orderId: null,
    orderType: "PAY",
  };
}

function makeFetch(
  responder: (callIndex: number, req: CapturedRequest) => Response | Promise<Response>,
): { fetchImpl: typeof fetch; requests: CapturedRequest[] } {
  const requests: CapturedRequest[] = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    const req: CapturedRequest = { url, init };
    requests.push(req);
    return responder(requests.length - 1, req);
  }) as typeof fetch;
  return { fetchImpl, requests };
}

function clockAt(ms: number): { now(): Date } {
  return { now: () => new Date(ms) };
}

async function readState(c: PoolClient): Promise<{
  last_success_at: Date | null;
  last_attempt_at: Date | null;
  window_started_at: Date | null;
  calls_in_window: number;
  retry_after_until: Date | null;
}> {
  const res = await c.query<{
    last_success_at: Date | null;
    last_attempt_at: Date | null;
    window_started_at: Date | null;
    calls_in_window: number;
    retry_after_until: Date | null;
  }>(
    `SELECT last_success_at, last_attempt_at, window_started_at,
            calls_in_window, retry_after_until
       FROM binance_sapi_sync_state WHERE id = true`,
  );
  return res.rows[0]!;
}

async function readStateFromPool(p: Pool): Promise<{
  last_success_at: Date | null;
  last_attempt_at: Date | null;
  window_started_at: Date | null;
  calls_in_window: number;
  retry_after_until: Date | null;
}> {
  const res = await p.query<{
    last_success_at: Date | null;
    last_attempt_at: Date | null;
    window_started_at: Date | null;
    calls_in_window: number;
    retry_after_until: Date | null;
  }>(
    `SELECT last_success_at, last_attempt_at, window_started_at,
            calls_in_window, retry_after_until
       FROM binance_sapi_sync_state WHERE id = true`,
  );
  return res.rows[0]!;
}

test(
  "S6: sync confirma pago exacto + código, guarda provider_ref y avanza last_success_at",
  { skip: gated },
  async () => {
    const p = await testPool();
    await withTestTransaction(p, async (c) => {
      await resetSyncState(c);
      const { orderId, paymentId } = await seedPendingPayment(c, {
        amount: "77.00123",
        note: "AAAAA",
      });
      const txTime = FIXED_MS - 30_000;
      const { fetchImpl, requests } = makeFetch(() =>
        jsonPage([
          {
            transactionId: "TX-OK-1",
            transactionTime: txTime,
            amount: "77.00123",
            currency: "USDT",
            note: "AAAAA",
            orderId: "binance-order-1",
            orderType: "PAY",
          },
        ]),
      );

      const result = await syncBinanceSapiPayments({
        pool: savepointPool(c),
        env: SAPI_ENV,
        manual: false,
        clock: clockAt(FIXED_MS),
        fetchImpl,
      });

      assert.deepEqual(result, {
        result: "synced",
        manual: false,
        calls: 1,
        pages: 1,
        confirmed: 1,
        lateConfirmed: 0,
        mismatched: 0,
        skipped: 0,
      });
      assert.equal(requests.length, 1);
      const req = requests[0]!;
      assert.equal(req.url.origin, "https://api.binance.com");
      assert.equal(req.url.pathname, "/sapi/v1/pay/transactions");
      const query = req.url.searchParams;
      assert.equal(String(query.get("startTime")), String(FIXED_MS - BINANCE_SAPI_INITIAL_LOOKBACK_MS));
      assert.equal(String(query.get("endTime")), String(FIXED_MS));
      assert.equal(query.get("limit"), "100");
      assert.equal(query.get("recvWindow"), "10000");
      assert.equal(String(query.get("timestamp")), String(FIXED_MS));
      const unsignedQuery = req.url.search.slice(1).split("&signature=")[0]!;
      assert.equal(
        query.get("signature"),
        signBinanceSapiQuery(SAPI_ENV.BINANCE_SAPI_API_SECRET, unsignedQuery),
      );
      const headers = new Headers(req.init?.headers);
      assert.equal(headers.get("X-MBX-APIKEY"), SAPI_ENV.BINANCE_SAPI_API_KEY);

      const pay = await c.query<{
        status: string;
        provider_ref: string | null;
        amount_received: string | null;
        raw_confirmation: Record<string, unknown>;
        confirmed_at: Date | null;
      }>(
        `SELECT status, provider_ref, amount_received::text AS amount_received,
                raw_confirmation, confirmed_at
           FROM payments WHERE id = $1`,
        [paymentId],
      );
      assert.equal(pay.rows[0]!.status, "confirmed");
      assert.equal(pay.rows[0]!.provider_ref, "TX-OK-1");
      assert.equal(pay.rows[0]!.amount_received, "77.00123000");
      assert.equal(pay.rows[0]!.confirmed_at?.getTime(), txTime);
      assert.deepEqual(pay.rows[0]!.raw_confirmation, {
        source: "binance_sapi",
        transaction: {
          transactionId: "TX-OK-1",
          transactionTime: txTime,
          amount: "77.00123",
          currency: "USDT",
          note: "AAAAA",
          orderId: "binance-order-1",
          orderType: "PAY",
        },
      });

      const order = await c.query<{ status: string }>(
        `SELECT status FROM orders WHERE id = $1`,
        [orderId],
      );
      assert.equal(order.rows[0]!.status, "paid");
      const job = await c.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM jobs
          WHERE type = 'order.paid' AND payload->>'orderId' = $1`,
        [orderId],
      );
      assert.equal(job.rows[0]!.n, 1);

      const state = await readState(c);
      assert.equal(state.last_success_at?.getTime(), FIXED_MS);
      assert.equal(state.last_attempt_at?.getTime(), FIXED_MS);
      assert.equal(state.calls_in_window, 1);
      assert.equal(state.retry_after_until, null);

      // El lock de sesión quedó liberado tras la corrida.
      const other = await p.connect();
      try {
        const got = await other.query<{ got: boolean }>(
          `SELECT pg_try_advisory_lock($1) AS got`,
          [SAPI_LOCK_KEY],
        );
        assert.equal(got.rows[0]!.got, true);
        await other.query(`SELECT pg_advisory_unlock($1)`, [SAPI_LOCK_KEY]);
      } finally {
        other.release();
      }
    });
  },
);

test(
  "S7: lookback desde last_success_at - 10 min, paginación por min(transactionTime) y replay idempotente",
  { skip: gated },
  async () => {
    const p = await testPool();
    await withTestTransaction(p, async (c) => {
      const lastSuccess = new Date(FIXED_MS - 60 * 60_000);
      await resetSyncState(c, { last_success_at: lastSuccess });
      const page1Times: number[] = [];
      for (let i = 0; i < 100; i += 1) {
        page1Times.push(FIXED_MS - 60_000 - i * 1000);
      }
      const minTime = Math.min(...page1Times);
      const txTime = FIXED_MS - 170_000;
      const { orderId, paymentId } = await seedPendingPayment(c, {
        amount: "88.00234",
        note: "BBBBB",
        createdAt: new Date(FIXED_MS - 180_000),
      });
      const page1 = page1Times.map((time, i) => dummyTransaction(i, time));
      const { fetchImpl, requests } = makeFetch((callIndex) => {
        if (callIndex === 0) return jsonPage(page1);
        return jsonPage([
          {
            transactionId: "TX-PAGE-2",
            transactionTime: txTime,
            amount: "88.00234",
            currency: "USDT",
            note: "BBBBB",
            orderId: null,
            orderType: "PAY",
          },
        ]);
      });

      const result = await syncBinanceSapiPayments({
        pool: savepointPool(c),
        env: SAPI_ENV,
        clock: clockAt(FIXED_MS),
        fetchImpl,
      });
      assert.equal(result.result, "synced");
      assert.equal(result.calls, 2);
      assert.equal(result.pages, 2);
      assert.equal(result.confirmed, 1);
      assert.equal(requests.length, 2);
      const expectedStart = lastSuccess.getTime() - BINANCE_SAPI_OVERLAP_MS;
      assert.equal(String(requests[0]!.url.searchParams.get("startTime")), String(expectedStart));
      assert.equal(String(requests[0]!.url.searchParams.get("endTime")), String(FIXED_MS));
      assert.equal(String(requests[1]!.url.searchParams.get("startTime")), String(expectedStart));
      assert.equal(String(requests[1]!.url.searchParams.get("endTime")), String(minTime - 1));

      const pay = await c.query<{ status: string; provider_ref: string | null }>(
        `SELECT status, provider_ref FROM payments WHERE id = $1`,
        [paymentId],
      );
      assert.equal(pay.rows[0]!.status, "confirmed");
      assert.equal(pay.rows[0]!.provider_ref, "TX-PAGE-2");
      const order = await c.query<{ status: string }>(
        `SELECT status FROM orders WHERE id = $1`,
        [orderId],
      );
      assert.equal(order.rows[0]!.status, "paid");

      // Replay: misma TX dentro del overlap → skip idempotente, sin doble efecto.
      const replayAt = FIXED_MS + 20_000;
      const replay = makeFetch(() =>
        jsonPage([
          {
            transactionId: "TX-PAGE-2",
            transactionTime: txTime,
            amount: "88.00234",
            currency: "USDT",
            note: "BBBBB",
            orderId: null,
            orderType: "PAY",
          },
        ]),
      );
      const result2 = await syncBinanceSapiPayments({
        pool: savepointPool(c),
        env: SAPI_ENV,
        clock: clockAt(replayAt),
        fetchImpl: replay.fetchImpl,
      });
      assert.equal(result2.result, "synced");
      assert.equal(result2.confirmed, 0);
      assert.equal(result2.skipped, 1);
      assert.equal(String(replay.requests[0]!.url.searchParams.get("startTime")), String(FIXED_MS - BINANCE_SAPI_OVERLAP_MS));
      const pay2 = await c.query<{ status: string; provider_ref: string | null }>(
        `SELECT status, provider_ref FROM payments WHERE id = $1`,
        [paymentId],
      );
      assert.equal(pay2.rows[0]!.status, "confirmed");
      assert.equal(pay2.rows[0]!.provider_ref, "TX-PAGE-2");
      const state = await readState(c);
      assert.equal(state.last_success_at?.getTime(), replayAt);
    });
  },
);

test(
  "S6: note no vacío distinto del código → mismatch + needs_attention sin confirmar",
  { skip: gated },
  async () => {
    const p = await testPool();
    await withTestTransaction(p, async (c) => {
      await resetSyncState(c);
      const { orderId, paymentId } = await seedPendingPayment(c, {
        amount: "99.00345",
        note: "ABCDE",
      });
      const txTime = FIXED_MS - 30_000;
      const { fetchImpl } = makeFetch(() =>
        jsonPage([
          {
            transactionId: "TX-MIS-1",
            transactionTime: txTime,
            amount: "99.00345",
            currency: "USDT",
            note: "ZZZZZ",
            orderId: null,
            orderType: "PAY",
          },
        ]),
      );

      const result = await syncBinanceSapiPayments({
        pool: savepointPool(c),
        env: SAPI_ENV,
        clock: clockAt(FIXED_MS),
        fetchImpl,
      });
      assert.equal(result.result, "synced");
      assert.equal(result.confirmed, 0);
      assert.equal(result.mismatched, 1);

      const pay = await c.query<{
        status: string;
        failure_reason: string | null;
        provider_ref: string | null;
        raw_confirmation: Record<string, unknown>;
        confirmed_at: Date | null;
      }>(
        `SELECT status, failure_reason, provider_ref, raw_confirmation, confirmed_at
           FROM payments WHERE id = $1`,
        [paymentId],
      );
      assert.equal(pay.rows[0]!.status, "mismatch");
      assert.equal(pay.rows[0]!.failure_reason, BINANCE_SAPI_NOTE_MISMATCH_REASON);
      assert.equal(pay.rows[0]!.provider_ref, "TX-MIS-1");
      assert.equal(pay.rows[0]!.confirmed_at, null);
      assert.equal(
        (pay.rows[0]!.raw_confirmation as { source: string }).source,
        "binance_sapi",
      );
      const order = await c.query<{ status: string; needs_attention: boolean }>(
        `SELECT status, needs_attention FROM orders WHERE id = $1`,
        [orderId],
      );
      assert.equal(order.rows[0]!.status, "pending_payment");
      assert.equal(order.rows[0]!.needs_attention, true);
      const job = await c.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM jobs
          WHERE type = 'order.paid' AND payload->>'orderId' = $1`,
        [orderId],
      );
      assert.equal(job.rows[0]!.n, 0);
    });
  },
);

test(
  "S6: note vacío confirma; moneda distinta de USDT se omite",
  { skip: gated },
  async () => {
    const p = await testPool();
    await withTestTransaction(p, async (c) => {
      await resetSyncState(c);
      const first = await seedPendingPayment(c, {
        amount: "66.00456",
        note: "EDCBA",
      });
      const second = await seedPendingPayment(c, {
        amount: "66.00457",
        note: "KMNPR",
      });
      const txTime = FIXED_MS - 30_000;
      const { fetchImpl } = makeFetch(() =>
        jsonPage([
          {
            transactionId: "TX-NONOTE",
            transactionTime: txTime,
            amount: "66.00456",
            currency: "USDT",
            note: null,
            orderId: null,
            orderType: "PAY",
          },
          {
            transactionId: "TX-BOB",
            transactionTime: txTime,
            amount: "66.00457",
            currency: "BOB",
            note: "KMNPR",
            orderId: null,
            orderType: "PAY",
          },
        ]),
      );

      const result = await syncBinanceSapiPayments({
        pool: savepointPool(c),
        env: SAPI_ENV,
        clock: clockAt(FIXED_MS),
        fetchImpl,
      });
      assert.equal(result.confirmed, 1);
      assert.equal(result.skipped, 1);
      const pay1 = await c.query<{ status: string; provider_ref: string | null }>(
        `SELECT status, provider_ref FROM payments WHERE id = $1`,
        [first.paymentId],
      );
      assert.equal(pay1.rows[0]!.status, "confirmed");
      assert.equal(pay1.rows[0]!.provider_ref, "TX-NONOTE");
      const pay2 = await c.query<{ status: string; provider_ref: string | null }>(
        `SELECT status, provider_ref FROM payments WHERE id = $1`,
        [second.paymentId],
      );
      assert.equal(pay2.rows[0]!.status, "pending");
      assert.equal(pay2.rows[0]!.provider_ref, null);
    });
  },
);

test(
  "S7: cooldown poll 10s / manual 2s, Retry-After de 429 y recuperación posterior",
  { skip: gated },
  async () => {
    const p = await testPool();
    await withTestTransaction(p, async (c) => {
      const empty = makeFetch(() => jsonPage([]));

      // Poll bloqueado por cooldown de 10 s; manual procede a los 5 s.
      await resetSyncState(c, {
        last_attempt_at: new Date(FIXED_MS - 5_000),
      });
      const pollBlocked = await syncBinanceSapiPayments({
        pool: savepointPool(c),
        env: SAPI_ENV,
        manual: false,
        clock: clockAt(FIXED_MS),
        fetchImpl: empty.fetchImpl,
      });
      assert.equal(pollBlocked.result, "throttled");
      assert.equal(empty.requests.length, 0);

      const manualOk = await syncBinanceSapiPayments({
        pool: savepointPool(c),
        env: SAPI_ENV,
        manual: true,
        clock: clockAt(FIXED_MS),
        fetchImpl: empty.fetchImpl,
      });
      assert.equal(manualOk.result, "synced");
      assert.equal(empty.requests.length, 1);

      // Manual también bloqueado dentro de los 2 s.
      await resetSyncState(c, {
        last_attempt_at: new Date(FIXED_MS - 1_000),
      });
      const manualBlocked = await syncBinanceSapiPayments({
        pool: savepointPool(c),
        env: SAPI_ENV,
        manual: true,
        clock: clockAt(FIXED_MS),
        fetchImpl: empty.fetchImpl,
      });
      assert.equal(manualBlocked.result, "throttled");
      assert.equal(empty.requests.length, 1);

      // retry_after_until vigente bloquea aun con manual.
      await resetSyncState(c, {
        retry_after_until: new Date(FIXED_MS + 30_000),
      });
      const retryBlocked = await syncBinanceSapiPayments({
        pool: savepointPool(c),
        env: SAPI_ENV,
        manual: true,
        clock: clockAt(FIXED_MS),
        fetchImpl: empty.fetchImpl,
      });
      assert.equal(retryBlocked.result, "throttled");
      assert.equal(empty.requests.length, 1);

      // 429 con Retry-After: persiste ventana + retry_after_until.
      await resetSyncState(c);
      const rateLimited = makeFetch(
        () =>
          new Response("{}", {
            status: 429,
            headers: { "retry-after": "30" },
          }),
      );
      const errorResult = await syncBinanceSapiPayments({
        pool: savepointPool(c),
        env: SAPI_ENV,
        manual: true,
        clock: clockAt(FIXED_MS),
        fetchImpl: rateLimited.fetchImpl,
      });
      assert.equal(errorResult.result, "error");
      assert.equal(errorResult.calls, 0);
      assert.equal(errorResult.pages, 0);
      const stateAfter429 = await readState(c);
      assert.equal(stateAfter429.last_success_at, null);
      assert.equal(stateAfter429.last_attempt_at?.getTime(), FIXED_MS);
      assert.equal(stateAfter429.calls_in_window, 1);
      assert.equal(stateAfter429.retry_after_until?.getTime(), FIXED_MS + 30_000);

      const stillBlocked = await syncBinanceSapiPayments({
        pool: savepointPool(c),
        env: SAPI_ENV,
        manual: true,
        clock: clockAt(FIXED_MS + 10_000),
        fetchImpl: empty.fetchImpl,
      });
      assert.equal(stillBlocked.result, "throttled");
      assert.equal(empty.requests.length, 1);

      const recovered = await syncBinanceSapiPayments({
        pool: savepointPool(c),
        env: SAPI_ENV,
        manual: true,
        clock: clockAt(FIXED_MS + 31_000),
        fetchImpl: empty.fetchImpl,
      });
      assert.equal(recovered.result, "synced");
      assert.equal(empty.requests.length, 2);
      const stateRecovered = await readState(c);
      assert.equal(stateRecovered.retry_after_until, null);
      assert.equal(stateRecovered.last_success_at?.getTime(), FIXED_MS + 31_000);

      // Sin credenciales → unconfigured sin tocar la red.
      const unconfigured = await syncBinanceSapiPayments({
        pool: savepointPool(c),
        env: {},
        clock: clockAt(FIXED_MS + 60_000),
        fetchImpl: empty.fetchImpl,
      });
      assert.equal(unconfigured.result, "unconfigured");
      assert.equal(empty.requests.length, 2);
    });
  },
);

test(
  "S7: guarda de 55 llamadas/min corta paginación parcial y se reinicia a los 60 s",
  { skip: gated },
  async () => {
    const p = await testPool();
    await withTestTransaction(p, async (c) => {
      const empty = makeFetch(() => jsonPage([]));

      // Ventana agotada: ni siquiera llama a Binance.
      await resetSyncState(c, {
        window_started_at: new Date(FIXED_MS - 10_000),
        calls_in_window: 55,
      });
      const exhausted = await syncBinanceSapiPayments({
        pool: savepointPool(c),
        env: SAPI_ENV,
        manual: true,
        clock: clockAt(FIXED_MS),
        fetchImpl: empty.fetchImpl,
      });
      assert.equal(exhausted.result, "throttled");
      assert.equal(exhausted.calls, 0);
      assert.equal(empty.requests.length, 0);
      assert.equal((await readState(c)).calls_in_window, 55);

      // En 54: hace 1 llamada (llega a 55), no completa paginación → partial/throttled.
      await resetSyncState(c, {
        window_started_at: new Date(FIXED_MS - 10_000),
        calls_in_window: 54,
      });
      const page100 = makeFetch(() =>
        jsonPage(
          Array.from({ length: 100 }, (_, i) =>
            dummyTransaction(i, FIXED_MS - 1_000 - i),
          ),
        ),
      );
      const partial = await syncBinanceSapiPayments({
        pool: savepointPool(c),
        env: SAPI_ENV,
        manual: true,
        clock: clockAt(FIXED_MS),
        fetchImpl: page100.fetchImpl,
      });
      assert.equal(partial.result, "throttled");
      assert.equal(partial.calls, 1);
      assert.equal(partial.pages, 1);
      assert.equal(page100.requests.length, 1);
      const partialState = await readState(c);
      assert.equal(partialState.calls_in_window, 55);
      assert.equal(partialState.last_success_at, null);
      assert.equal(partialState.last_attempt_at?.getTime(), FIXED_MS);

      // Pasada la ventana de 60 s se reinicia el contador y sincroniza.
      await resetSyncState(c, {
        window_started_at: new Date(FIXED_MS - 61_000),
        calls_in_window: 55,
      });
      const fresh = makeFetch(() => jsonPage([]));
      const afterWindow = await syncBinanceSapiPayments({
        pool: savepointPool(c),
        env: SAPI_ENV,
        manual: true,
        clock: clockAt(FIXED_MS),
        fetchImpl: fresh.fetchImpl,
      });
      assert.equal(afterWindow.result, "synced");
      assert.equal(afterWindow.calls, 1);
      assert.equal(fresh.requests.length, 1);
      const freshState = await readState(c);
      assert.equal(freshState.calls_in_window, 1);
      assert.equal(freshState.window_started_at?.getTime(), FIXED_MS);
    });
  },
);

test(
  "S6: pago tardío se confirma como late_confirmed con caso y needs_attention",
  { skip: gated },
  async () => {
    const p = await testPool();
    await withTestTransaction(p, async (c) => {
      await resetSyncState(c);
      const { orderId, paymentId } = await seedPendingPayment(c, {
        amount: "55.00567",
        note: "ATEX2",
        orderCreatedAt: new Date(FIXED_MS - 2 * 60 * 60_000),
        orderExpiresAt: new Date(FIXED_MS - 60_000),
        createdAt: new Date(FIXED_MS - 10 * 60_000),
      });
      const txTime = FIXED_MS - 30_000;
      const { fetchImpl } = makeFetch(() =>
        jsonPage([
          {
            transactionId: "TX-LATE-1",
            transactionTime: txTime,
            amount: "55.00567",
            currency: "USDT",
            note: "ATEX2",
            orderId: null,
            orderType: "PAY",
          },
        ]),
      );

      const result = await syncBinanceSapiPayments({
        pool: savepointPool(c),
        env: SAPI_ENV,
        clock: clockAt(FIXED_MS),
        fetchImpl,
      });
      assert.equal(result.result, "synced");
      assert.equal(result.confirmed, 0);
      assert.equal(result.lateConfirmed, 1);

      const pay = await c.query<{ status: string; provider_ref: string | null }>(
        `SELECT status, provider_ref FROM payments WHERE id = $1`,
        [paymentId],
      );
      assert.equal(pay.rows[0]!.status, "late_confirmed");
      assert.equal(pay.rows[0]!.provider_ref, "TX-LATE-1");
      const order = await c.query<{ status: string; needs_attention: boolean }>(
        `SELECT status, needs_attention FROM orders WHERE id = $1`,
        [orderId],
      );
      assert.equal(order.rows[0]!.status, "pending_payment");
      assert.equal(order.rows[0]!.needs_attention, true);
      const late = await c.query<{ reason: string; source: string }>(
        `SELECT reason, source FROM payment_late_confirmations WHERE payment_id = $1`,
        [paymentId],
      );
      assert.equal(late.rows[0]!.reason, "effective_expired");
      assert.equal(late.rows[0]!.source, "poll");
      const job = await c.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM jobs
          WHERE type = 'order.paid' AND payload->>'orderId' = $1`,
        [orderId],
      );
      assert.equal(job.rows[0]!.n, 0);
    });
  },
);

test(
  "S7: corrida concurrente con lock tomado devuelve throttled sin llamar a Binance",
  { skip: gated },
  async () => {
    const p = await testPool();
    await withTestTransaction(p, async (c) => {
      await resetSyncState(c);
      const other = await p.connect();
      try {
        await other.query(`SELECT pg_advisory_lock($1)`, [SAPI_LOCK_KEY]);
        const fetcher = makeFetch(() => jsonPage([]));
        const result = await syncBinanceSapiPayments({
          pool: savepointPool(c),
          env: SAPI_ENV,
          manual: true,
          clock: clockAt(FIXED_MS),
          fetchImpl: fetcher.fetchImpl,
        });
        assert.equal(result.result, "throttled");
        assert.equal(result.calls, 0);
        assert.equal(fetcher.requests.length, 0);
      } finally {
        await other.query(`SELECT pg_advisory_unlock($1)`, [SAPI_LOCK_KEY]);
        other.release();
      }
    });
  },
);

test(
  "S7: fallo en página 2 revierte confirmaciones parciales y no avanza last_success_at",
  { skip: gated },
  async () => {
    const p = await testPool();
    await withTestTransaction(p, async (c) => {
      await resetSyncState(c);
      const { orderId, paymentId } = await seedPendingPayment(c, {
        amount: "91.00777",
        note: "PAG2X",
      });
      const txTime = FIXED_MS - 30_000;
      const page1 = [
        {
          transactionId: "TX-PAGE2-FAIL",
          transactionTime: txTime,
          amount: "91.00777",
          currency: "USDT",
          note: "PAG2X",
          orderId: null,
          orderType: "PAY",
        },
        ...Array.from({ length: 99 }, (_, i) =>
          dummyTransaction(i, FIXED_MS - 40_000 - i),
        ),
      ];
      const { fetchImpl } = makeFetch((callIndex) => {
        if (callIndex === 0) return jsonPage(page1);
        throw new Error("fallo de red en página 2");
      });

      const result = await syncBinanceSapiPayments({
        pool: savepointPool(c),
        env: SAPI_ENV,
        manual: false,
        clock: clockAt(FIXED_MS),
        fetchImpl,
      });

      assert.equal(result.result, "error");
      assert.equal(result.calls, 1);
      assert.equal(result.pages, 1);
      const pay = await c.query<{ status: string; provider_ref: string | null }>(
        `SELECT status, provider_ref FROM payments WHERE id = $1`,
        [paymentId],
      );
      assert.equal(pay.rows[0]!.status, "pending");
      assert.equal(pay.rows[0]!.provider_ref, null);
      const order = await c.query<{ status: string }>(
        `SELECT status FROM orders WHERE id = $1`,
        [orderId],
      );
      assert.equal(order.rows[0]!.status, "pending_payment");
      const job = await c.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM jobs
          WHERE type = 'order.paid' AND payload->>'orderId' = $1`,
        [orderId],
      );
      assert.equal(job.rows[0]!.n, 0);
      const state = await readState(c);
      assert.equal(state.last_success_at, null);
      assert.equal(state.last_attempt_at?.getTime(), FIXED_MS);
      assert.equal(state.calls_in_window, 2);
    });
  },
);

test(
  "S7 concurrencia real: varias sincronizaciones simultáneas confirman una sola vez",
  { skip: gated },
  async () => {
    const p = await testPool();
    let orderId: string | null = null;
    try {
      const setup = await p.connect();
      try {
        await setup.query("BEGIN");
        await resetSyncState(setup);
        const seeded = await seedPendingPayment(setup, {
          amount: "92.00888",
          note: "PARA2",
        });
        orderId = seeded.orderId;
        await setup.query("COMMIT");
      } catch (err) {
        await setup.query("ROLLBACK").catch(() => {});
        throw err;
      } finally {
        setup.release();
      }

      const txTime = FIXED_MS - 30_000;
      const { fetchImpl, requests } = makeFetch(() =>
        jsonPage([
          {
            transactionId: "TX-PARALLEL-1",
            transactionTime: txTime,
            amount: "92.00888",
            currency: "USDT",
            note: "PARA2",
            orderId: null,
            orderType: "PAY",
          },
        ]),
      );

      const results = await Promise.all(
        Array.from({ length: 4 }, () =>
          syncBinanceSapiPayments({
            pool: p,
            env: SAPI_ENV,
            manual: true,
            clock: clockAt(FIXED_MS),
            fetchImpl,
          }),
        ),
      );

      assert.equal(results.filter((r) => r.result === "synced").length, 1);
      assert.equal(results.filter((r) => r.result === "throttled").length, 3);
      assert.equal(results.reduce((sum, r) => sum + r.confirmed, 0), 1);
      assert.equal(requests.length, 1);

      const pay = await p.query<{ status: string; provider_ref: string | null }>(
        `SELECT status, provider_ref FROM payments WHERE order_id = $1`,
        [orderId],
      );
      assert.equal(pay.rows[0]!.status, "confirmed");
      assert.equal(pay.rows[0]!.provider_ref, "TX-PARALLEL-1");
      const job = await p.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM jobs
          WHERE type = 'order.paid' AND payload->>'orderId' = $1`,
        [orderId],
      );
      assert.equal(job.rows[0]!.n, 1);
      const state = await readStateFromPool(p);
      assert.equal(state.last_success_at?.getTime(), FIXED_MS);
    } finally {
      const cleanup = await p.connect();
      try {
        await cleanup.query("BEGIN");
        if (orderId !== null) {
          await cleanup.query(
            `DELETE FROM jobs WHERE payload->>'orderId' = $1`,
            [orderId],
          );
          await cleanup.query(`DELETE FROM payments WHERE order_id = $1`, [
            orderId,
          ]);
          await cleanup.query(`DELETE FROM orders WHERE id = $1`, [orderId]);
        }
        await resetSyncState(cleanup);
        await cleanup.query("COMMIT");
      } catch (err) {
        await cleanup.query("ROLLBACK").catch(() => {});
        throw err;
      } finally {
        cleanup.release();
      }
    }
  },
);
