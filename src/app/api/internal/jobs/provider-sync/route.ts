import { timingSafeEqual } from "node:crypto";
import { getPool } from "../../../../../lib/db/pool";
import {
  FORBIDDEN,
  INTERNAL_TICK_UNAUTHORIZED,
} from "../../../../../lib/errors/codes";
import { BusinessError, toProblemResponse } from "../../../../../lib/errors/problem";
import { newCorrelationId } from "../../../../../lib/errors/correlation";
import { runProviderSync } from "../../../../../features/vemper/application/sync-catalog";
import { createZonaMovieClient } from "../../../../../features/vemper/adapters/zonamovie/http-zonamovie-client";
import { providerRequestLogger } from "../../../../../features/vemper/data/provider-requests";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const INSTANCE = "/api/internal/jobs/provider-sync";

function secretsEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

/**
 * Sync del catálogo en créditos + saldo (Z2). Auth: Bearer CRON_SECRET
 * (timing-safe). Lock por proveedor dentro del caso de uso.
 */
export async function POST(req: Request): Promise<Response> {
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
    const correlationId = newCorrelationId();
    const db = getPool();
    const result = await runProviderSync({
      pool: db,
      client: createZonaMovieClient({
        context: { correlationId },
        onAttempt: providerRequestLogger(db),
      }),
      correlationId,
    });
    if (result.status === "skipped") {
      return Response.json({ skipped: result.reason }, { status: 200 });
    }
    return Response.json({ data: result }, { status: 200 });
  } catch (err) {
    if (err instanceof BusinessError) {
      return toProblemResponse(err, { instance: INSTANCE });
    }
    return toProblemResponse(new BusinessError(FORBIDDEN), { instance: INSTANCE });
  }
}
