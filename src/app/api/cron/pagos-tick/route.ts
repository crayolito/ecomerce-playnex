import { timingSafeEqual } from "node:crypto";
import { getPool } from "../../../../lib/db/pool";
import { FORBIDDEN, UNAUTHENTICATED } from "../../../../lib/errors/codes";
import { BusinessError, toProblemResponse } from "../../../../lib/errors/problem";
import { sweepExpireJobs } from "../../../../features/checkout/lib/expire-order";
import { pollPendingBinancePayments } from "../../../../features/payments/lib/binance-poll";

export const runtime = "nodejs";

function secretsEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

/**
 * Tick interno: expire sweep + poll backup Binance.
 * Auth: Bearer CRON_SECRET (timing-safe).
 */
export async function POST(req: Request): Promise<Response> {
  const expected = (process.env.CRON_SECRET ?? "").trim();
  if (!expected) {
    return toProblemResponse(new BusinessError(FORBIDDEN), {
      instance: "/api/cron/pagos-tick",
    });
  }
  const auth = req.headers.get("authorization") ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  if (!token || !secretsEqual(token, expected)) {
    return toProblemResponse(new BusinessError(UNAUTHENTICATED), {
      instance: "/api/cron/pagos-tick",
    });
  }

  const pool = getPool();
  try {
    const expire = await sweepExpireJobs({
      db: pool,
      workerId: "pagos-tick",
    });
    const poll = await pollPendingBinancePayments({ db: pool });
    return Response.json({
      data: { expire, poll },
    });
  } catch (err) {
    if (err instanceof BusinessError) {
      return toProblemResponse(err, { instance: "/api/cron/pagos-tick" });
    }
    return toProblemResponse(new BusinessError(FORBIDDEN), {
      instance: "/api/cron/pagos-tick",
    });
  }
}
