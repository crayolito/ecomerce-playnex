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
import { runFulfillmentTick } from "../../../../../features/entrega/infra/tick";
import { runProviderTick } from "../../../../../features/vemper/infra/tick";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const INSTANCE = "/api/internal/jobs/fulfillment-tick";
const TICK = "fulfillment-tick";

/**
 * Tick dedicado de Entrega: consume `fulfillment/order.release`.
 * Auth: Bearer CRON_SECRET (timing-safe). Nahora consume `fulfillment`.
 * No consume `post_payment` (Antifraude) ni `post_payment` (Pagos).
 */
export async function POST(req: Request): Promise<Response> {
  const denied = requireCronBearer(req, INSTANCE);
  if (denied) return denied;

  const correlationId = requestIdsFromRequest(req).correlationId;
  const run = startTickRun({ tick: TICK, correlationId });
  try {
    const result = await runFulfillmentTick({
      db: getPool(),
      workerId: "fulfillment-tick",
      correlationId,
    });
    if (!result.locked) {
      run.finish();
      return withRequestCorrelation(
        Response.json({ skipped: "locked" }, { status: 200 }),
        req,
      );
    }
    // Kick inmediato post-release: los intents recién creados se ejecutan YA
    // (sin esperar el cron del tick de proveedor). El lock de proveedor hace
    // que un kick duplicado no haga nada; los fallos caen al backoff normal.
    const providerKicks: Record<string, unknown> = {};
    for (const provider of result.providersWithNewIntents) {
      try {
        providerKicks[provider] = await runProviderTick({
          db: getPool(),
          provider,
          correlationId: result.correlationId,
        });
      } catch {
        providerKicks[provider] = { error: "kick_failed" };
      }
    }
    run.finish({ ...result, providerKicks });
    return withRequestCorrelation(
      Response.json({ data: { ...result, providerKicks } }, { status: 200 }),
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
  }
}
