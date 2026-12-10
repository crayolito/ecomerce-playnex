import { requireCronBearer } from "../../../../../lib/auth/cron-auth";
import { getPool } from "../../../../../lib/db/pool";
import { BusinessError, toProblemResponse } from "../../../../../lib/errors/problem";
import { internalFailure } from "../../../../../lib/errors/internal-failure";
import { runFulfillmentTick } from "../../../../../features/entrega/infra/tick";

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
    return Response.json({ data: result }, { status: 200 });
  } catch (err) {
    if (err instanceof BusinessError) {
      return toProblemResponse(err, { instance: INSTANCE });
    }
    return internalFailure(INSTANCE, "internal_tick_failed", err);
  }
}
