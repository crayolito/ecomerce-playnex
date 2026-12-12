import { requireCronBearer } from "../../../../../lib/auth/cron-auth";
import { getPool } from "../../../../../lib/db/pool";
import { readProviderParam } from "../../../../../lib/ops/provider-param";
import { VALIDATION_FAILED } from "../../../../../lib/errors/codes";
import { BusinessError, toProblemResponse } from "../../../../../lib/errors/problem";
import { newCorrelationId } from "../../../../../lib/errors/correlation";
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
  if (!param.ok) return validationError(INSTANCE);

  const db = getPool();
  const correlationId = newCorrelationId();
  const run = startTickRun({ tick: TICK, correlationId });
  try {
    if (param.explicit) {
      const account = await getProviderAccount(db, param.provider);
      if (!account) return validationError(INSTANCE);
    }

    const result = await runProviderTick({
      db,
      provider: param.provider,
      correlationId,
    });
    if (!result.locked) {
      run.finish();
      return Response.json({ skipped: "locked" }, { status: 200 });
    }
    run.finish(result);
    return Response.json({ data: result }, { status: 200 });
  } catch (err) {
    run.fail(err);
    if (err instanceof BusinessError) {
      return toProblemResponse(err, { instance: INSTANCE });
    }
    return internalFailure(INSTANCE, "internal_tick_failed", err);
  }
}

function validationError(instance: string): Response {
  return toProblemResponse(new BusinessError(VALIDATION_FAILED, "provider inválido"), {
    instance,
  });
}
