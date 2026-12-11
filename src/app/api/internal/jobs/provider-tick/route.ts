import { timingSafeEqual } from "node:crypto";
import { getPool } from "../../../../../lib/db/pool";
import {
  FORBIDDEN,
  INTERNAL_TICK_UNAUTHORIZED,
} from "../../../../../lib/errors/codes";
import { BusinessError, toProblemResponse } from "../../../../../lib/errors/problem";
import { newCorrelationId } from "../../../../../lib/errors/correlation";
import { runProviderTick } from "../../../../../features/vemper/infra/tick";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const INSTANCE = "/api/internal/jobs/provider-tick";

function secretsEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

/**
 * Tick de proveedores sin webhooks (Z4): sondeo y reintento de intents.
 * Auth: Bearer CRON_SECRET (timing-safe) + advisory lock por proveedor.
 * `?provider=` opcional (default `zonamovie`); cada proveedor corre en su
 * propio lock y con su propio breaker/edad máxima (0015).
 */
export async function POST(req: Request): Promise<Response> {
  const providerParam = new URL(req.url).searchParams.get("provider") ?? "";
  const provider = /^[a-z][a-z0-9_]{1,31}$/.test(providerParam) ? providerParam : "zonamovie";
  const expected = (process.env.CRON_SECRET ?? "").trim();
  if (!expected) {
    return toProblemResponse(new BusinessError(INTERNAL_TICK_UNAUTHORIZED), {
      instance: INSTANCE,
    });
  }
  const auth = req.headers.get("authorization") ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  if (!token || !secretsEqual(token, expected)) {
    return toProblemResponse(new BusinessError(INTERNAL_TICK_UNAUTHORIZED), {
      instance: INSTANCE,
    });
  }

  try {
    const result = await runProviderTick({
      db: getPool(),
      provider,
      correlationId: newCorrelationId(),
    });
    if (!result.locked) {
      return Response.json({ skipped: "locked" }, { status: 200 });
    }
    return Response.json({ data: result }, { status: 200 });
  } catch (err) {
    if (err instanceof BusinessError) {
      return toProblemResponse(err, { instance: INSTANCE });
    }
    return toProblemResponse(new BusinessError(FORBIDDEN), { instance: INSTANCE });
  }
}
