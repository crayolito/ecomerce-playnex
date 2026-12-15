import type { PoolClient } from "pg";
import { requireCronBearer } from "../../../../../lib/auth/cron-auth";
import { getPool } from "../../../../../lib/db/pool";
import {
  releaseAdvisoryLock,
  tryAcquireAdvisoryLock,
} from "../../../../../lib/db/advisory-lock";
import { BusinessError } from "../../../../../lib/errors/problem";
import { requestIdsFromRequest } from "../../../../../lib/errors/correlation";
import {
  toProblemResponseForRequest,
  withRequestCorrelation,
} from "../../../../../lib/errors/route-response";
import { internalFailure } from "../../../../../lib/errors/internal-failure";
import { startTickRun } from "../../../../../lib/ops/tick-run-log";
import { runEmailTick } from "../../../../../features/checkout/lib/email/email-tick";
import { getTransactionalEmailPort } from "../../../../../features/cuenta/lib/email";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const INSTANCE = "/api/internal/jobs/email-tick";
const TICK = "email-tick";
/** Namespace del scheduler: `424_<slot>_001` (registro `email-tick`). */
const EMAIL_TICK_LOCK_KEY = 4247001;

/**
 * Tick del outbox de correo: despacha por `type` los 3 eventos que usan la cola
 * `email` (`pagos.refund_state` + los 2 de pedido). Auth: Bearer CRON_SECRET
 * (timing-safe). No consume `fulfillment` ni `post_payment`: cada cola tiene su
 * tick.
 *
 * El lock se toma en el handler y el worker corre sobre la **misma** conexión:
 * una segunda corrida responde `{ skipped: "locked" }` sin tocar filas.
 */
export async function POST(req: Request): Promise<Response> {
  const denied = requireCronBearer(req, INSTANCE);
  if (denied) return denied;

  const run = startTickRun({
    tick: TICK,
    correlationId: requestIdsFromRequest(req).correlationId,
  });
  let client: PoolClient | null = null;
  try {
    client = await getPool().connect();
    const acquired = await tryAcquireAdvisoryLock(client, EMAIL_TICK_LOCK_KEY);
    if (!acquired) {
      run.finish();
      return withRequestCorrelation(
        Response.json({ skipped: "locked" }, { status: 200 }),
        req,
      );
    }

    const result = await runEmailTick({
      db: client,
      emailPort: getTransactionalEmailPort(),
      workerId: "email-tick",
    });
    run.finish(result);
    return withRequestCorrelation(
      Response.json({ data: result }, { status: 200 }),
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
        await releaseAdvisoryLock(client, EMAIL_TICK_LOCK_KEY);
      } catch {
        /* el lock muere con la sesión */
      }
      client.release();
    }
  }
}
