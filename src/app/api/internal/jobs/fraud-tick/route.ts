import { timingSafeEqual } from "node:crypto";
import { getPool } from "../../../../../lib/db/pool";
import { FORBIDDEN, UNAUTHENTICATED } from "../../../../../lib/errors/codes";
import { BusinessError, toProblemResponse } from "../../../../../lib/errors/problem";
import { runFraudTick } from "../../../../../features/antifraud/application/fraud-tick";

export const runtime = "nodejs";

const INSTANCE = "/api/internal/jobs/fraud-tick";

function secretsEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

function purgeDaysFromEnv(): number | null {
  const raw = (process.env.ANTIFRAUD_PURGE_DAYS ?? "").trim();
  if (!raw) return null;
  const value = Number(raw);
  return Number.isInteger(value) && value > 0 ? value : null;
}

/**
 * Tick del antifraude: drena `post_payment/order.paid` y `fraud/fraud.delay`.
 * Auth: Bearer CRON_SECRET (timing-safe). No consume `fulfillment`.
 */
export async function POST(req: Request): Promise<Response> {
  const expected = (process.env.CRON_SECRET ?? "").trim();
  if (!expected) {
    return toProblemResponse(new BusinessError(FORBIDDEN), { instance: INSTANCE });
  }
  const auth = req.headers.get("authorization") ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  if (!token || !secretsEqual(token, expected)) {
    return toProblemResponse(new BusinessError(UNAUTHENTICATED), { instance: INSTANCE });
  }

  try {
    const tick = await runFraudTick({
      db: getPool(),
      workerId: "fraud-tick",
      purgeDays: purgeDaysFromEnv(),
    });
    return Response.json({ data: tick });
  } catch (err) {
    if (err instanceof BusinessError) {
      return toProblemResponse(err, { instance: INSTANCE });
    }
    return toProblemResponse(new BusinessError(FORBIDDEN), { instance: INSTANCE });
  }
}
