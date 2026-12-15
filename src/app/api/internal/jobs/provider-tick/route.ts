import { requireCronBearer } from "../../../../../lib/auth/cron-auth";
import { getPool } from "../../../../../lib/db/pool";
import { readProviderParam } from "../../../../../lib/ops/provider-param";
import { VALIDATION_FAILED } from "../../../../../lib/errors/codes";
import { BusinessError } from "../../../../../lib/errors/problem";
import { requestIdsFromRequest } from "../../../../../lib/errors/correlation";
import {
  toProblemResponseForRequest,
  withRequestCorrelation,
} from "../../../../../lib/errors/route-response";
import { internalFailure } from "../../../../../lib/errors/internal-failure";
import { startTickRun } from "../../../../../lib/ops/tick-run-log";
import { runProviderTick } from "../../../../../features/vemper/infra/tick";
import { getProviderAccount } from "../../../../../features/vemper/data/provider-accounts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const INSTANCE = "/api/internal/jobs/provider-tick";
const TICK = "provider-tick";

/**
 * Tick de proveedores sin webhooks (Z4): sondeo y reintento de intents.
 * Auth: Bearer CRON_SECRET vía el gate único + advisory lock por proveedor.
 * `?provider=` validado contra `provider_accounts` (AC-OPS45); ausente ⇒
 * default documentado. Cada proveedor corre en su propio lock y con su propio
 * breaker/edad máxima (0015).
 */
export async function POST(req: Request): Promise<Response> {
  const denied = requireCronBearer(req, INSTANCE);
  if (denied) return denied;

  const param = readProviderParam(req.url);
  if (!param.ok) return validationError(INSTANCE, req);

  const db = getPool();
  const correlationId = requestIdsFromRequest(req).correlationId;
  const run = startTickRun({ tick: TICK, correlationId });
  try {
    if (param.explicit) {
      const account = await getProviderAccount(db, param.provider);
      if (!account) return validationError(INSTANCE, req);
    }

    const result = await runProviderTick({
      db,
      provider: param.provider,
      correlationId,
    });
    if (!result.locked) {
      run.finish();
      return withRequestCorrelation(
        Response.json({ skipped: "locked" }, { status: 200 }),
        req,
      );
    }
    run.finish(result);
    return withRequestCorrelation(Response.json({ data: result }, { status: 200 }), req);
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

function validationError(instance: string, request: Request): Response {
  return toProblemResponseForRequest({
    error: new BusinessError(VALIDATION_FAILED, "provider inválido"),
    request,
    instance,
    event: "provider_tick_validation_failed",
  });
}
