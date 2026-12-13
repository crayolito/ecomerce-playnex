import "server-only";
import type { Pool, PoolClient } from "pg";
import type { EnvLike } from "./binance-config";
import { loadBinancePayConfig } from "./binance-config";
import {
  binanceQueryMatchesUsdExpectation,
  createBinancePayClient,
} from "./binance-client";
import { confirmPayment } from "./confirm-payment";

export type BinancePollResult = {
  scanned: number;
  confirmed: number;
  skipped: number;
};

/**
 * Backup del webhook: Query Order sobre payments binance_pay pending con provider_ref.
 * Limita batch; confirm idempotente (dedup order.paid vía confirmPayment).
 */
export async function pollPendingBinancePayments(input: {
  db: Pool | PoolClient;
  env?: EnvLike;
  limit?: number;
}): Promise<BinancePollResult> {
  const config = loadBinancePayConfig(input.env ?? process.env);
  if (!config) {
    return { scanned: 0, confirmed: 0, skipped: 0 };
  }

  const limit = Math.min(Math.max(input.limit ?? 20, 1), 50);
  const pending = await input.db.query<{
    id: string;
    amount_expected: string;
    provider_ref: string;
  }>(
    `SELECT id, amount_expected::text AS amount_expected, provider_ref
     FROM payments
     WHERE method_code = 'binance_pay'
       AND status = 'pending'
       AND provider_ref IS NOT NULL
     ORDER BY created_at ASC
     LIMIT $1`,
    [limit],
  );

  const client = createBinancePayClient(config);
  let confirmed = 0;
  let skipped = 0;

  for (const row of pending.rows) {
    const query = await client.queryOrder(row.provider_ref);
    if (
      binanceQueryMatchesUsdExpectation({
        query,
        expectedUsdAmount: row.amount_expected,
      }).result !== "MATCH"
    ) {
      skipped += 1;
      continue;
    }

    const conn =
      "connect" in input.db
        ? await (input.db as Pool).connect()
        : (input.db as PoolClient);
    const ownsConn = "connect" in input.db;
    try {
      if (ownsConn) await conn.query("BEGIN");
      await confirmPayment(conn, {
        paymentId: row.id,
        amountReceived: row.amount_expected,
        rawConfirmation: { source: "binance_poll", query },
      });
      if (ownsConn) await conn.query("COMMIT");
      confirmed += 1;
    } catch {
      if (ownsConn) {
        try {
          await conn.query("ROLLBACK");
        } catch {
          /* original manda */
        }
      }
      skipped += 1;
    } finally {
      if (ownsConn) conn.release();
    }
  }

  return { scanned: pending.rows.length, confirmed, skipped };
}
