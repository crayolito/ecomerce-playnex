import { requireCronBearer } from "../../../../../lib/auth/cron-auth";
import { getPool } from "../../../../../lib/db/pool";
import { readProviderParam } from "../../../../../lib/ops/provider-param";
import { VALIDATION_FAILED } from "../../../../../lib/errors/codes";
import { BusinessError, toProblemResponse } from "../../../../../lib/errors/problem";
import { newCorrelationId } from "../../../../../lib/errors/correlation";
import { internalFailure } from "../../../../../lib/errors/internal-failure";
import { startTickRun } from "../../../../../lib/ops/tick-run-log";
import { runProviderSync } from "../../../../../features/vemper/application/sync-catalog";
import { createZonaMovieClient } from "../../../../../features/vemper/adapters/zonamovie/http-zonamovie-client";
import { getProviderAccount } from "../../../../../features/vemper/data/provider-accounts";
import { providerRequestLogger } from "../../../../../features/vemper/data/provider-requests";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const INSTANCE = "/api/internal/jobs/provider-sync";
const TICK = "provider-sync";

/**
 * Sync del catálogo en créditos + saldo (Z2). Auth: Bearer CRON_SECRET vía el
 * gate único. `?provider=` validado contra `provider_accounts` (AC-OPS45);
 * ausente ⇒ default documentado. Lock por proveedor dentro del caso de uso.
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

    const result = await runProviderSync({
      pool: db,
      client: createZonaMovieClient({
        context: { correlationId },
        onAttempt: providerRequestLogger(db),
      }),
      provider: param.provider,
      correlationId,
    });
    if (result.status === "skipped" && result.reason === "in_progress") {
      run.finish();
      return Response.json({ skipped: "in_progress" }, { status: 200 });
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
