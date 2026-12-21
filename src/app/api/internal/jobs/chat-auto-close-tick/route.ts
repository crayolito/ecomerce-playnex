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
import { runChatAutoCloseTick } from "../../../../../features/chat/application/chat-auto-close";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const INSTANCE = "/api/internal/jobs/chat-auto-close-tick";
const TICK = "chat-auto-close-tick";
/** Namespace del scheduler: `424_<slot>_001` (registro `chat-auto-close-tick`). */
const CHAT_AUTO_CLOSE_LOCK_KEY = 4249501;

/**
 * Tick S5: auto-cierre de conversaciones `general` sin actividad por 24 h
 * (`COALESCE(last_message_at, created_at)`). Auth: Bearer CRON_SECRET. Lock en
 * el handler sobre la misma conexión del worker; la segunda corrida responde
 * `{skipped:"locked"}`. Respuesta OK: `{data:{closed:<count>}}`.
 */
export async function POST(req: Request): Promise<Response> {
  const denied = requireCronBearer(req, INSTANCE);
  if (denied) return denied;

  const correlationId = requestIdsFromRequest(req).correlationId;
  const run = startTickRun({ tick: TICK, correlationId });
  let client: PoolClient | null = null;
  try {
    client = await getPool().connect();
    const acquired = await tryAcquireAdvisoryLock(client, CHAT_AUTO_CLOSE_LOCK_KEY);
    if (!acquired) {
      run.finish();
      return withRequestCorrelation(
        Response.json({ skipped: "locked" }, { status: 200 }),
        req,
      );
    }

    const result = await runChatAutoCloseTick({ db: client, correlationId });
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
        await releaseAdvisoryLock(client, CHAT_AUTO_CLOSE_LOCK_KEY);
      } catch {
        /* el lock muere con la sesión */
      }
      client.release();
    }
  }
}
