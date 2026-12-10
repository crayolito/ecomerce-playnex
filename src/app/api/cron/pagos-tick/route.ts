import { requireCronBearer } from "../../../../lib/auth/cron-auth";
import { getPool } from "../../../../lib/db/pool";
import { UNAUTHENTICATED } from "../../../../lib/errors/codes";
import { BusinessError, toProblemResponse } from "../../../../lib/errors/problem";
import { internalFailure } from "../../../../lib/errors/internal-failure";
import { sweepExpireJobs } from "../../../../features/checkout/lib/expire-order";
import { pollPendingBinancePayments } from "../../../../features/payments/lib/binance-poll";

export const runtime = "nodejs";

const INSTANCE = "/api/cron/pagos-tick";

/**
 * Tick interno: expire sweep + poll backup Binance.
 * Auth: Bearer CRON_SECRET (timing-safe).
 */
export async function POST(req: Request): Promise<Response> {
  const denied = requireCronBearer(req, INSTANCE, UNAUTHENTICATED);
  if (denied) return denied;

  const pool = getPool();
  try {
    const expire = await sweepExpireJobs({
      db: pool,
      workerId: "pagos-tick",
    });
    const poll = await pollPendingBinancePayments({ db: pool });
    return Response.json({
      data: { expire, poll },
    });
  } catch (err) {
    if (err instanceof BusinessError) {
      return toProblemResponse(err, { instance: "/api/cron/pagos-tick" });
    }
    return internalFailure(INSTANCE, "internal_tick_failed", err);
  }
}
