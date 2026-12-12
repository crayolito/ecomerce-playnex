import { requireCronBearer } from "../../../../../lib/auth/cron-auth";
import { getPool } from "../../../../../lib/db/pool";
import { BusinessError, toProblemResponse } from "../../../../../lib/errors/problem";
import { internalFailure } from "../../../../../lib/errors/internal-failure";
import { runFraudTick } from "../../../../../features/antifraud/application/fraud-tick";

export const runtime = "nodejs";

const INSTANCE = "/api/internal/jobs/fraud-tick";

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

  try {
    const tick = await runFraudTick({
      db: getPool(),
      workerId: "fraud-tick",
      purgeDays: purgeDaysFromEnv(),
    });
    // D-6: `locked` es "obtuve el lock"; sin él no hay trabajo ⇒ no-op explícito.
    if (!tick.locked) return Response.json({ skipped: "locked" }, { status: 200 });
    return Response.json({ data: tick });
  } catch (err) {
    if (err instanceof BusinessError) {
      return toProblemResponse(err, { instance: INSTANCE });
    }
    return internalFailure(INSTANCE, "internal_tick_failed", err);
  }
}
