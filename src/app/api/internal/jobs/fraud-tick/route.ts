import { requireCronBearer } from "../../../../../lib/auth/cron-auth";
import { getPool } from "../../../../../lib/db/pool";
import { BusinessError } from "../../../../../lib/errors/problem";
import { requestIdsFromRequest } from "../../../../../lib/errors/correlation";
import {
  toProblemResponseForRequest,
  withRequestCorrelation,
} from "../../../../../lib/errors/route-response";
import { internalFailure } from "../../../../../lib/errors/internal-failure";
import { startTickRun } from "../../../../../lib/ops/tick-run-log";
import { runFraudTick } from "../../../../../features/antifraud/application/fraud-tick";

export const runtime = "nodejs";

const INSTANCE = "/api/internal/jobs/fraud-tick";
const TICK = "fraud-tick";

function purgeDaysFromEnv(): number | null {
  const raw = (process.env.ANTIFRAUD_PURGE_DAYS ?? "").trim();
  if (!raw) return null;
  const value = Number(raw);
  return Number.isInteger(value) && value > 0 ? value : null;
}

/**
 * Tick del antifraude: drena `post_payment/order.paid` y `fraud/fraud.delay`.
 * Auth: Bearer CRON_SECRET (timing-safe). No consume `fulfillment`.
 */
export async function POST(req: Request): Promise<Response> {
  const denied = requireCronBearer(req, INSTANCE);
  if (denied) return denied;

  const run = startTickRun({
    tick: TICK,
    correlationId: requestIdsFromRequest(req).correlationId,
  });
  try {
    const tick = await runFraudTick({
      db: getPool(),
      workerId: "fraud-tick",
      purgeDays: purgeDaysFromEnv(),
    });
    // D-6: `locked` es "obtuve el lock"; sin él no hay trabajo ⇒ no-op explícito.
    if (!tick.locked) {
      run.finish();
      return withRequestCorrelation(
        Response.json({ skipped: "locked" }, { status: 200 }),
        req,
      );
    }
    run.finish(tick);
    return withRequestCorrelation(Response.json({ data: tick }), req);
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
  }
}
