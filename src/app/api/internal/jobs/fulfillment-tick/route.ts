import { timingSafeEqual } from "node:crypto";
import { getPool } from "../../../../../lib/db/pool";
import {
  FORBIDDEN,
  INTERNAL_TICK_UNAUTHORIZED,
} from "../../../../../lib/errors/codes";
import { BusinessError, toProblemResponse } from "../../../../../lib/errors/problem";
import { runFulfillmentTick } from "../../../../../features/entrega/infra/tick";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const INSTANCE = "/api/internal/jobs/fulfillment-tick";

function secretsEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

/**
 * Tick dedicado de Entrega: consume `fulfillment/order.release`.
 * Auth: Bearer CRON_SECRET (timing-safe). Nahora consume `fulfillment`.
 * No consume `post_payment` (Antifraude) ni `post_payment` (Pagos).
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
    const result = await runFulfillmentTick({
      db: getPool(),
      workerId: "fulfillment-tick",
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
