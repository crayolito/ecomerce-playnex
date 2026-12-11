import { requireCronBearer } from "../../../../../lib/auth/cron-auth";
import { getPool } from "../../../../../lib/db/pool";
import { BusinessError, toProblemResponse } from "../../../../../lib/errors/problem";
import { internalFailure } from "../../../../../lib/errors/internal-failure";
import { runFulfillmentTick } from "../../../../../features/entrega/infra/tick";
import { runProviderTick } from "../../../../../features/vemper/infra/tick";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const INSTANCE = "/api/internal/jobs/fulfillment-tick";

/**
 * Tick dedicado de Entrega: consume `fulfillment/order.release`.
 * Auth: Bearer CRON_SECRET (timing-safe). Nahora consume `fulfillment`.
 * No consume `post_payment` (Antifraude) ni `post_payment` (Pagos).
 */
export async function POST(req: Request): Promise<Response> {
  const denied = requireCronBearer(req, INSTANCE);
  if (denied) return denied;

  try {
    const result = await runFulfillmentTick({
      db: getPool(),
      workerId: "fulfillment-tick",
    });
    if (!result.locked) {
      return Response.json({ skipped: "locked" }, { status: 200 });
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
      } catch (kickError) {
        providerKicks[provider] = { error: "kick_failed" };
      }
    }
    return Response.json({ data: { ...result, providerKicks } }, { status: 200 });
  } catch (err) {
    if (err instanceof BusinessError) {
      return toProblemResponse(err, { instance: INSTANCE });
    }
    return internalFailure(INSTANCE, "internal_tick_failed", err);
  }
}
