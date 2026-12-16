import type { PoolClient } from "pg";
import { requireCronBearer } from "../../../../../lib/auth/cron-auth";
import { getPool } from "../../../../../lib/db/pool";
import {
  releaseAdvisoryLock,
  tryAcquireAdvisoryLock,
} from "../../../../../lib/db/advisory-lock";
import { runRetentionPurge } from "../../../../../lib/db/purge";
import { requestIdsFromRequest } from "../../../../../lib/errors/correlation";
import { withRequestCorrelation } from "../../../../../lib/errors/route-response";
import { internalFailure } from "../../../../../lib/errors/internal-failure";
import { startTickRun } from "../../../../../lib/ops/tick-run-log";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const INSTANCE = "/api/internal/jobs/purge-tick";
const TICK = "purge-tick";
/** Namespace del scheduler: `424_<slot>_001` (registro `purge-tick`). */
const PURGE_TICK_LOCK_KEY = 4249001;

/**
 * Tick de retención: sesiones, tokens y contacto de invitado. **Borra datos.**
 * Auth: Bearer CRON_SECRET. Lock propio para la corrida completa; las 3
 * funciones van en la misma sesión, cada una en su transacción.
 *
 * Este handler no se activa en el deploy (P0 va con cero jobs): la primera
 * corrida real la hace el DEV con dump + dry-run (spec §6.3).
 */
export async function POST(req: Request): Promise<Response> {
  const denied = requireCronBearer(req, INSTANCE);
  if (denied) return denied;

  const correlationId = requestIdsFromRequest(req).correlationId;
  const run = startTickRun({ tick: TICK, correlationId });
  let client: PoolClient | null = null;
  try {
    client = await getPool().connect();
    const acquired = await tryAcquireAdvisoryLock(client, PURGE_TICK_LOCK_KEY);
    if (!acquired) {
      run.finish();
      return withRequestCorrelation(
        Response.json({ skipped: "locked" }, { status: 200 }),
        req,
      );
    }

    const purge = await runRetentionPurge({ client, correlationId });
    if (purge.error !== null) {
      run.fail(purge.error);
      return internalFailure(INSTANCE, "internal_tick_failed", purge.error, req);
    }
    run.finish(purge.data);
    return withRequestCorrelation(
      Response.json({ data: purge.data }, { status: 200 }),
      req,
    );
  } catch (err) {
    run.fail(err);
    return internalFailure(INSTANCE, "internal_tick_failed", err, req);
  } finally {
    if (client) {
      try {
        await releaseAdvisoryLock(client, PURGE_TICK_LOCK_KEY);
      } catch {
        /* el lock muere con la sesión */
      }
      client.release();
    }
  }
}
