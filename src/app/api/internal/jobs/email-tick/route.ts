import type { PoolClient } from "pg";
import { requireCronBearer } from "../../../../../lib/auth/cron-auth";
import { getPool } from "../../../../../lib/db/pool";
import {
  releaseAdvisoryLock,
  tryAcquireAdvisoryLock,
} from "../../../../../lib/db/advisory-lock";
import { BusinessError, toProblemResponse } from "../../../../../lib/errors/problem";
import { internalFailure } from "../../../../../lib/errors/internal-failure";
import { runRefundEmailTick } from "../../../../../features/checkout/lib/email/refund-state-email";
import { getTransactionalEmailPort } from "../../../../../features/cuenta/lib/email";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const INSTANCE = "/api/internal/jobs/email-tick";
/** Namespace del scheduler: `424_<slot>_001` (registro `email-tick`). */
const EMAIL_TICK_LOCK_KEY = 4247001;

/**
 * Tick del outbox de correo: consume `email / pagos.refund_state`.
 * Auth: Bearer CRON_SECRET (timing-safe). No consume `fulfillment` ni
 * `post_payment`: cada cola tiene su tick.
 *
 * El lock se toma en el handler y el worker corre sobre la **misma** conexión:
 * una segunda corrida responde `{ skipped: "locked" }` sin tocar filas.
 */
export async function POST(req: Request): Promise<Response> {
  const denied = requireCronBearer(req, INSTANCE);
  if (denied) return denied;

  let client: PoolClient | null = null;
  try {
    client = await getPool().connect();
    const acquired = await tryAcquireAdvisoryLock(client, EMAIL_TICK_LOCK_KEY);
    if (!acquired) return Response.json({ skipped: "locked" }, { status: 200 });

    const result = await runRefundEmailTick({
      db: client,
      emailPort: getTransactionalEmailPort(),
      workerId: "email-tick",
    });
    return Response.json({ data: result }, { status: 200 });
  } catch (err) {
    if (err instanceof BusinessError) {
      return toProblemResponse(err, { instance: INSTANCE });
    }
    return internalFailure(INSTANCE, "internal_tick_failed", err);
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
