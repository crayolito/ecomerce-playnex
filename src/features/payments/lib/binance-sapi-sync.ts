import "server-only";
import type { Pool, PoolClient } from "pg";
import { ORDER_NOT_PAYABLE } from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import { describeError, logEvent } from "../../../lib/log/app-log";
import {
  releaseAdvisoryLock,
  tryAcquireAdvisoryLock,
} from "../../../lib/db/advisory-lock";
import type { EnvLike } from "./binance-config";
import {
  BinanceSapiError,
  createBinanceSapiClient,
  type BinanceSapiPage,
  type BinanceSapiTransaction,
} from "./binance-sapi-client";
import { loadBinanceSapiConfig } from "./binance-sapi-config";
import { confirmPayment } from "./confirm-payment";
import { isPositiveDecimal } from "./payment-amount";
import type { BinanceSyncResultValue } from "../../checkout/lib/contract";

/**
 * Sincronización SAPI (`GET /sapi/v1/pay/transactions`) — S6/S7.
 *
 * - Ventana: `last_success_at - 10 min` (o 24 h si nunca hubo éxito) hasta ahora.
 * - Paginación por `endTime = min(transactionTime) - 1 ms`, tope por corrida.
 * - Guarda de 55 llamadas en ventana móvil de 60 s + cooldown por modo
 *   (poll 10 s / manual 2 s) + `Retry-After` de 429/418.
 * - Corridas concurrentes se coalescen con advisory lock de sesión.
 * - `last_success_at` solo avanza tras procesar y commitear todas las páginas.
 * - Matching por monto exacto + `transactionId` idempotente; note no vacío
 *   distinto del `note_code` → `mismatch` con `PAYMENT_NOTE_MISMATCH`.
 */

export const BINANCE_SAPI_CALL_WINDOW_MS = 60_000;
export const BINANCE_SAPI_MAX_CALLS_PER_WINDOW = 55;
export const BINANCE_SAPI_PAGE_LIMIT = 100;
export const BINANCE_SAPI_MAX_PAGES_PER_RUN = 10;
export const BINANCE_SAPI_POLL_COOLDOWN_MS = 10_000;
export const BINANCE_SAPI_MANUAL_COOLDOWN_MS = 2_000;
export const BINANCE_SAPI_OVERLAP_MS = 10 * 60_000;
export const BINANCE_SAPI_INITIAL_LOOKBACK_MS = 24 * 60 * 60_000;
export const BINANCE_SAPI_CURRENCY = "USDT";
export const BINANCE_SAPI_NOTE_MISMATCH_REASON = "PAYMENT_NOTE_MISMATCH";
const BINANCE_SAPI_SYNC_LOCK_KEY = 424_050_001;

export type BinanceSapiSyncResultValue = BinanceSyncResultValue;

export type BinanceSapiSyncResult = {
  result: BinanceSapiSyncResultValue;
  manual: boolean;
  calls: number;
  pages: number;
  confirmed: number;
  lateConfirmed: number;
  mismatched: number;
  skipped: number;
};

export type SyncBinanceSapiInput = {
  pool: Pick<Pool, "connect">;
  env?: EnvLike;
  manual?: boolean;
  clock?: { now(): Date };
  fetchImpl?: typeof fetch;
  correlationId?: string;
};

type SyncStateRow = {
  last_success_at: Date | null;
  last_attempt_at: Date | null;
  window_started_at: Date | null;
  calls_in_window: number;
  retry_after_until: Date | null;
};

type CandidatePaymentRow = {
  id: string;
  order_id: string;
  note_code: string | null;
  amount_expected: string;
};

type ApplyOutcome = "confirmed" | "late_confirmed" | "mismatch" | "skipped";

function emptyResult(
  result: BinanceSapiSyncResultValue,
  manual: boolean,
): BinanceSapiSyncResult {
  return {
    result,
    manual,
    calls: 0,
    pages: 0,
    confirmed: 0,
    lateConfirmed: 0,
    mismatched: 0,
    skipped: 0,
  };
}

function pgCode(err: unknown): string {
  return typeof err === "object" && err !== null && "code" in err
    ? String((err as { code: unknown }).code)
    : "";
}

/** Snapshot persistible: solo la allowlist de campos de la transacción. */
function transactionSnapshot(tx: BinanceSapiTransaction): unknown {
  return {
    source: "binance_sapi",
    transaction: {
      transactionId: tx.transactionId,
      transactionTime: tx.transactionTime,
      amount: tx.amount,
      currency: tx.currency,
      note: tx.note,
      orderId: tx.orderId,
      orderType: tx.orderType,
    },
  };
}

async function applyTransaction(
  client: PoolClient,
  tx: BinanceSapiTransaction,
  correlationId: string,
): Promise<ApplyOutcome> {
  if (!isPositiveDecimal(tx.amount) || tx.currency !== BINANCE_SAPI_CURRENCY) {
    return "skipped";
  }

  const used = await client.query(
    `SELECT 1 FROM payments WHERE provider_ref = $1 LIMIT 1`,
    [tx.transactionId],
  );
  if (used.rows[0]) return "skipped";

  const txIso = new Date(tx.transactionTime).toISOString();
  const candidate = await client.query<CandidatePaymentRow>(
    `SELECT id,
            order_id,
            note_code,
            amount_expected::text AS amount_expected
     FROM payments
     WHERE method_code = 'binance_pay'
       AND note_code IS NOT NULL
       AND status IN ('created', 'pending')
       AND amount_expected = $1::numeric
       AND created_at <= $2::timestamptz + interval '60 seconds'
       AND created_at >= $2::timestamptz - interval '24 hours'
     ORDER BY created_at DESC, id DESC
     LIMIT 1`,
    [tx.amount, txIso],
  );
  const payment = candidate.rows[0];
  if (!payment) return "skipped";

  await client.query("SAVEPOINT binance_sapi_apply");
  try {
    const snapshot = transactionSnapshot(tx);

    if (tx.note !== null && tx.note !== payment.note_code) {
      // Mismo orden de locks que `confirmPayment` (orders → payments) para
      // evitar deadlocks con una confirmación concurrente del mismo pago.
      await client.query(`SELECT id FROM orders WHERE id = $1 FOR UPDATE`, [
        payment.order_id,
      ]);
      const updated = await client.query<{ id: string }>(
        `UPDATE payments
         SET status = 'mismatch',
             failure_reason = $2,
             provider_ref = $3,
             raw_confirmation = $4::jsonb,
             updated_at = $5::timestamptz
         WHERE id = $1 AND status IN ('created', 'pending')
         RETURNING id`,
        [
          payment.id,
          BINANCE_SAPI_NOTE_MISMATCH_REASON,
          tx.transactionId,
          JSON.stringify(snapshot),
          txIso,
        ],
      );
      if (!updated.rows[0]) {
        await client.query("RELEASE SAVEPOINT binance_sapi_apply");
        return "skipped";
      }
      await client.query(
        `UPDATE orders
         SET needs_attention = true, updated_at = $2::timestamptz
         WHERE id = $1`,
        [payment.order_id, txIso],
      );
      await client.query("RELEASE SAVEPOINT binance_sapi_apply");
      logEvent("warn", "binance_sapi_note_mismatch", {
        correlationId,
        paymentId: payment.id,
        orderId: payment.order_id,
        transactionId: tx.transactionId,
        reason: BINANCE_SAPI_NOTE_MISMATCH_REASON,
      });
      return "mismatch";
    }

    const confirmed = await confirmPayment(client, {
      paymentId: payment.id,
      amountReceived: payment.amount_expected,
      rawConfirmation: snapshot,
      clock: { now: () => new Date(tx.transactionTime) },
      source: "poll",
      correlationId: `binance-sapi:${tx.transactionId}`,
    });
    await client.query(
      `UPDATE payments SET provider_ref = $2 WHERE id = $1`,
      [payment.id, tx.transactionId],
    );
    await client.query("RELEASE SAVEPOINT binance_sapi_apply");
    return confirmed.outcome === "late_confirmed"
      ? "late_confirmed"
      : "confirmed";
  } catch (err) {
    await client.query("ROLLBACK TO SAVEPOINT binance_sapi_apply");
    await client.query("RELEASE SAVEPOINT binance_sapi_apply");
    if (
      (err instanceof BusinessError && err.code === ORDER_NOT_PAYABLE) ||
      pgCode(err) === "23505"
    ) {
      return "skipped";
    }
    throw err;
  }
}

async function persistErrorState(
  client: PoolClient,
  state: {
    nowDate: Date;
    windowStart: number | null;
    calls: number;
    retryUntil: string | null;
  },
  correlationId: string,
): Promise<void> {
  try {
    await client.query(
      `UPDATE binance_sapi_sync_state
       SET window_started_at = $1::timestamptz,
           calls_in_window = $2,
           last_attempt_at = $3::timestamptz,
           retry_after_until = COALESCE($4::timestamptz, retry_after_until),
           updated_at = now()
       WHERE id = true`,
      [
        state.windowStart === null
          ? null
          : new Date(state.windowStart).toISOString(),
        state.calls,
        state.nowDate.toISOString(),
        state.retryUntil,
      ],
    );
  } catch (stateErr) {
    logEvent("error", "binance_sapi_state_update_failed", {
      correlationId,
      error: describeError(stateErr),
    });
  }
}

export async function syncBinanceSapiPayments(
  input: SyncBinanceSapiInput,
): Promise<BinanceSapiSyncResult> {
  const manual = input.manual === true;
  const correlationId =
    input.correlationId ?? `binance-sapi:${manual ? "manual" : "poll"}`;
  const config = loadBinanceSapiConfig(input.env ?? process.env);
  if (!config) return emptyResult("unconfigured", manual);

  const clock = input.clock ?? { now: () => new Date() };
  const client = await input.pool.connect();
  let locked = false;

  try {
    locked = await tryAcquireAdvisoryLock(client, BINANCE_SAPI_SYNC_LOCK_KEY);
    if (!locked) return emptyResult("throttled", manual);

    const sapi = createBinanceSapiClient(config, {
      fetchImpl: input.fetchImpl,
      clock,
    });
    const nowDate = clock.now();
    const nowMs = nowDate.getTime();

    await client.query("BEGIN");
    await client.query(
      `INSERT INTO binance_sapi_sync_state (id) VALUES (true)
       ON CONFLICT (id) DO NOTHING`,
    );
    const stateRes = await client.query<SyncStateRow>(
      `SELECT last_success_at,
              last_attempt_at,
              window_started_at,
              calls_in_window,
              retry_after_until
       FROM binance_sapi_sync_state
       WHERE id = true
       FOR UPDATE`,
    );
    const state = stateRes.rows[0];
    if (!state) {
      await client.query("ROLLBACK");
      return emptyResult("error", manual);
    }

    const cooldownMs = manual
      ? BINANCE_SAPI_MANUAL_COOLDOWN_MS
      : BINANCE_SAPI_POLL_COOLDOWN_MS;
    if (
      (state.retry_after_until !== null &&
        state.retry_after_until.getTime() > nowMs) ||
      (state.last_attempt_at !== null &&
        nowMs - state.last_attempt_at.getTime() < cooldownMs)
    ) {
      await client.query("ROLLBACK");
      return emptyResult("throttled", manual);
    }

    const endTime = nowMs;
    const startTime =
      state.last_success_at !== null
        ? state.last_success_at.getTime() - BINANCE_SAPI_OVERLAP_MS
        : endTime - BINANCE_SAPI_INITIAL_LOOKBACK_MS;

    let windowStart: number | null =
      state.window_started_at !== null
        ? state.window_started_at.getTime()
        : null;
    let calls = state.calls_in_window;
    let pageEnd = endTime;
    let pages = 0;
    let callsMade = 0;
    let confirmed = 0;
    let lateConfirmed = 0;
    let mismatched = 0;
    let skipped = 0;
    let completed = false;

    try {
      for (;;) {
        if (pages >= BINANCE_SAPI_MAX_PAGES_PER_RUN) break;
        if (
          windowStart === null ||
          nowMs - windowStart >= BINANCE_SAPI_CALL_WINDOW_MS
        ) {
          windowStart = nowMs;
          calls = 0;
        }
        if (calls >= BINANCE_SAPI_MAX_CALLS_PER_WINDOW) break;

        calls += 1;
        await client.query(
          `UPDATE binance_sapi_sync_state
           SET window_started_at = $1::timestamptz,
               calls_in_window = $2,
               last_attempt_at = $3::timestamptz,
               updated_at = now()
           WHERE id = true`,
          [new Date(windowStart).toISOString(), calls, nowDate.toISOString()],
        );

        const page: BinanceSapiPage = await sapi.getPayTransactions({
          startTime,
          endTime: pageEnd,
          limit: BINANCE_SAPI_PAGE_LIMIT,
        });
        callsMade += 1;
        pages += 1;

        for (const tx of page.transactions) {
          const outcome = await applyTransaction(client, tx, correlationId);
          if (outcome === "confirmed") confirmed += 1;
          else if (outcome === "late_confirmed") lateConfirmed += 1;
          else if (outcome === "mismatch") mismatched += 1;
          else skipped += 1;
        }

        if (page.rawCount < BINANCE_SAPI_PAGE_LIMIT) {
          completed = true;
          break;
        }
        let minTime: number | null = null;
        for (const tx of page.transactions) {
          if (minTime === null || tx.transactionTime < minTime) {
            minTime = tx.transactionTime;
          }
        }
        if (minTime === null) {
          logEvent("warn", "binance_sapi_page_unpaginable", {
            correlationId,
            pages,
          });
          completed = true;
          break;
        }
        pageEnd = minTime - 1;
        if (pageEnd < startTime) {
          completed = true;
          break;
        }
      }
    } catch (err) {
      try {
        await client.query("ROLLBACK");
      } catch {
        /* el error original manda */
      }
      const isSapi = err instanceof BinanceSapiError;
      const kind = isSapi ? err.kind : "unexpected";
      const status = isSapi ? err.status : null;
      const apiCode = isSapi ? err.apiCode : null;
      const retryAfterSeconds = isSapi ? err.retryAfterSeconds : null;
      let retryUntil: string | null = null;
      if (
        isSapi &&
        err.kind === "http" &&
        (err.status === 429 || err.status === 418) &&
        err.retryAfterSeconds !== null &&
        err.retryAfterSeconds > 0
      ) {
        retryUntil = new Date(
          nowMs + err.retryAfterSeconds * 1000,
        ).toISOString();
      }
      await persistErrorState(
        client,
        { nowDate, windowStart, calls, retryUntil },
        correlationId,
      );
      logEvent("error", "binance_sapi_sync_failed", {
        correlationId,
        manual,
        kind,
        status,
        apiCode,
        retryAfterSeconds,
        error: describeError(err),
      });
      return {
        result: "error",
        manual,
        calls: callsMade,
        pages,
        confirmed: 0,
        lateConfirmed: 0,
        mismatched: 0,
        skipped: 0,
      };
    }

    if (callsMade === 0) {
      await client.query("ROLLBACK");
      return emptyResult("throttled", manual);
    }

    const ws = windowStart ?? nowMs;
    if (completed) {
      await client.query(
        `UPDATE binance_sapi_sync_state
         SET last_success_at = $1::timestamptz,
             last_attempt_at = $2::timestamptz,
             window_started_at = $3::timestamptz,
             calls_in_window = $4,
             retry_after_until = NULL,
             updated_at = now()
         WHERE id = true`,
        [
          new Date(endTime).toISOString(),
          nowDate.toISOString(),
          new Date(ws).toISOString(),
          calls,
        ],
      );
    } else {
      await client.query(
        `UPDATE binance_sapi_sync_state
         SET last_attempt_at = $1::timestamptz,
             window_started_at = $2::timestamptz,
             calls_in_window = $3,
             updated_at = now()
         WHERE id = true`,
        [nowDate.toISOString(), new Date(ws).toISOString(), calls],
      );
    }
    await client.query("COMMIT");

    if (!completed) {
      logEvent("warn", "binance_sapi_sync_partial", {
        correlationId,
        manual,
        pages,
        calls: callsMade,
      });
    }

    return {
      result: completed ? "synced" : "throttled",
      manual,
      calls: callsMade,
      pages,
      confirmed,
      lateConfirmed,
      mismatched,
      skipped,
    };
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch {
      /* el error original manda */
    }
    logEvent("error", "binance_sapi_sync_failed", {
      correlationId,
      manual,
      error: describeError(err),
    });
    return emptyResult("error", manual);
  } finally {
    if (locked) {
      try {
        await releaseAdvisoryLock(client, BINANCE_SAPI_SYNC_LOCK_KEY);
      } catch {
        /* la sesión se cierra al liberar el cliente */
      }
    }
    client.release();
  }
}
