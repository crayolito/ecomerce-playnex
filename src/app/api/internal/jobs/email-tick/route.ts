import { requireCronBearer } from "../../../../../lib/auth/cron-auth";
import { getPool } from "../../../../../lib/db/pool";
import { BusinessError, toProblemResponse } from "../../../../../lib/errors/problem";
import { internalFailure } from "../../../../../lib/errors/internal-failure";
import { runRefundEmailTick } from "../../../../../features/checkout/lib/email/refund-state-email";
import { getTransactionalEmailPort } from "../../../../../features/cuenta/lib/email";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const INSTANCE = "/api/internal/jobs/email-tick";

/**
 * Tick del outbox de correo: consume `email / pagos.refund_state`.
 * Auth: Bearer CRON_SECRET (timing-safe). No consume `fulfillment` ni
 * `post_payment`: cada cola tiene su tick.
 */
export async function POST(req: Request): Promise<Response> {
  const denied = requireCronBearer(req, INSTANCE);
  if (denied) return denied;

  try {
    const result = await runRefundEmailTick({
      db: getPool(),
      emailPort: getTransactionalEmailPort(),
      workerId: "email-tick",
    });
    return Response.json({ data: result }, { status: 200 });
  } catch (err) {
    if (err instanceof BusinessError) {
      return toProblemResponse(err, { instance: INSTANCE });
    }
    return internalFailure(INSTANCE, "internal_tick_failed", err);
  }
}
