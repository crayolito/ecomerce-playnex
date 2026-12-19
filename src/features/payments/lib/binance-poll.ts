import "server-only";
import type { Pool, PoolClient } from "pg";
import { applyBinanceQueryToPayment } from "./binance-apply-query";
import type { EnvLike } from "./binance-config";
import { getCachedPaymentCredentials } from "../application/payment-credentials-cache";
import { createBinancePayClient } from "./binance-client";
import type { BinanceQueryOrderResult } from "./binance-client";

export type BinancePollResult = {
  scanned: number;
  confirmed: number;
  skipped: number;
};

/**
 * Backup del webhook: Query Order sobre payments binance_pay pending con provider_ref.
 * Limita batch; confirm idempotente (dedup order.paid vía confirmPayment) y
 * `MISMATCH` deja el pago en revisión fuera del alcance de próximos polls.
 *
 * `queryOrder` es la costura de test: permite ejercitar la transición real
 * contra PostgreSQL sin llamar a Binance.
 */
export async function pollPendingBinancePayments(input: {
  db: Pool | PoolClient;
  env?: EnvLike;
  limit?: number;
  queryOrder?: (providerRef: string) => Promise<BinanceQueryOrderResult>;
}): Promise<BinancePollResult> {
  const resolved = await getCachedPaymentCredentials("binance_pay", {
    db: input.db,
    env: input.env ?? process.env,
  });
  const config = resolved.values;
  if (!config || resolved.source === "unavailable") {
    return { scanned: 0, confirmed: 0, skipped: 0 };
  }

  const limit = Math.min(Math.max(input.limit ?? 20, 1), 50);
  const pending = await input.db.query<{
    id: string;
    provider_ref: string;
  }>(
    `SELECT id, provider_ref
     FROM payments
     WHERE method_code = 'binance_pay'
       AND status = 'pending'
       AND provider_ref IS NOT NULL
     ORDER BY created_at ASC
     LIMIT $1`,
    [limit],
  );

  let confirmed = 0;
  let skipped = 0;

  for (const row of pending.rows) {
    const query =
      input.queryOrder !== undefined
        ? await input.queryOrder(row.provider_ref)
        : await createBinancePayClient(
            config,
            undefined,
            `binance-poll:${row.id}`,
          ).queryOrder(row.provider_ref);

    const conn =
      "connect" in input.db
        ? await (input.db as Pool).connect()
        : (input.db as PoolClient);
    const ownsConn = "connect" in input.db;
    try {
      if (ownsConn) await conn.query("BEGIN");
      const applied = await applyBinanceQueryToPayment(conn, {
        paymentId: row.id,
        query,
        source: "poll",
        correlationId: `binance-poll:${row.id}`,
        rawConfirmation: { source: "binance_poll", query },
      });
      if (ownsConn) await conn.query("COMMIT");
      if (applied.result === "MATCH" && applied.outcome === "confirmed") {
        confirmed += 1;
      } else {
        skipped += 1;
      }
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
