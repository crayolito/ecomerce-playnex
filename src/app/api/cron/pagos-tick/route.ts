import type { PoolClient } from "pg";
import { requireCronBearer } from "../../../../lib/auth/cron-auth";
import { getPool } from "../../../../lib/db/pool";
import {
  releaseAdvisoryLock,
  tryAcquireAdvisoryLock,
} from "../../../../lib/db/advisory-lock";
import { internalFailure } from "../../../../lib/errors/internal-failure";
import { BusinessError } from "../../../../lib/errors/problem";
import { requestIdsFromRequest } from "../../../../lib/errors/correlation";
import {
  toProblemResponseForRequest,
  withRequestCorrelation,
} from "../../../../lib/errors/route-response";
import { startTickRun } from "../../../../lib/ops/tick-run-log";
import { sweepExpireJobs } from "../../../../features/checkout/lib/expire-order";
import { pollPendingBinancePayments } from "../../../../features/payments/lib/binance-poll";

export const runtime = "nodejs";

const INSTANCE = "/api/cron/pagos-tick";
const TICK = "pagos-tick";
/** Namespace del scheduler: `424_<slot>_001` (registro `pagos-tick`). */
const PAGOS_TICK_LOCK_KEY = 4248001;

/**
 * Tick interno: expire sweep + poll backup Binance.
 * Auth: Bearer CRON_SECRET (timing-safe).
 *
 * El lock cubre la corrida completa (expire + poll), no un trabajo suelto: una
 * segunda corrida responde `{ skipped: "locked" }` sin ejecutar ninguna de las
 * dos fases. El orden sweep → poll es contrato (memoria #326).
 */
export async function POST(req: Request): Promise<Response> {
  const denied = requireCronBearer(req, INSTANCE);
  if (denied) return denied;

  const pool = getPool();
  const run = startTickRun({
    tick: TICK,
    correlationId: requestIdsFromRequest(req).correlationId,
  });
  let client: PoolClient | null = null;
  try {
    client = await pool.connect();
    const acquired = await tryAcquireAdvisoryLock(client, PAGOS_TICK_LOCK_KEY);
    if (!acquired) {
      run.finish();
      return withRequestCorrelation(
        Response.json({ skipped: "locked" }, { status: 200 }),
        req,
      );
    }

    const expire = await sweepExpireJobs({ db: pool, workerId: "pagos-tick" });
    const poll = await pollPendingBinancePayments({ db: pool });
    run.finish({ expire, poll });
    return withRequestCorrelation(
      Response.json({
        data: { expire, poll },
      }),
      req,
    );
  } catch (err) {
    run.fail(err);
    if (err instanceof BusinessError) {
      return toProblemResponseForRequest({
        error: err,
        request: req,
        instance: INSTANCE,
        event: "internal_tick_failed",
      });
    }
    return internalFailure(INSTANCE, "internal_tick_failed", err, req);
  } finally {
    if (client) {
      try {
        await releaseAdvisoryLock(client, PAGOS_TICK_LOCK_KEY);
      } catch {
        /* el lock muere con la sesión */
      }
      client.release();
    }
  }
}
