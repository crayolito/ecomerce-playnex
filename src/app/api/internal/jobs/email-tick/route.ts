import { timingSafeEqual } from "node:crypto";
import { getPool } from "../../../../../lib/db/pool";
import {
  FORBIDDEN,
  INTERNAL_TICK_UNAUTHORIZED,
} from "../../../../../lib/errors/codes";
import { BusinessError, toProblemResponse } from "../../../../../lib/errors/problem";
import { runRefundEmailTick } from "../../../../../features/checkout/lib/email/refund-state-email";
import { getTransactionalEmailPort } from "../../../../../features/cuenta/lib/email";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const INSTANCE = "/api/internal/jobs/email-tick";

function secretsEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

/**
 * Tick del outbox de correo: consume `email / pagos.refund_state`.
 * Auth: Bearer CRON_SECRET (timing-safe). No consume `fulfillment` ni
 * `post_payment`: cada cola tiene su tick.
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
    const result = await runRefundEmailTick({
      db: getPool(),
      emailPort: getTransactionalEmailPort(),
      workerId: "email-tick",
    });
    return Response.json({ data: result }, { status: 200 });
  } catch (err) {
    if (err instanceof BusinessError) {
      return toProblemResponse(err, { instance: INSTANCE });
    }
    return toProblemResponse(new BusinessError(FORBIDDEN), { instance: INSTANCE });
  }
}
