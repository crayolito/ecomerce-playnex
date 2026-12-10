import { getPool } from "../../../../lib/db/pool";
import {
  INTERNAL_ERROR,
  VALIDATION_FAILED,
} from "../../../../lib/errors/codes";
import {
  BusinessError,
  toProblemResponse,
} from "../../../../lib/errors/problem";
import { resolveClientIp } from "../../../../lib/net/client-ip";
import { recoverRequestSchema } from "../../../../features/checkout/lib/contract";
import { recoverOrdersByGuestEmail } from "../../../../features/checkout/lib/order-access";
import {
  assertRateLimit,
  CHECKOUT_RL,
} from "../../../../features/checkout/lib/rate-limit";
import { createTurnstileCaptchaPort } from "../../../../features/checkout/lib/turnstile/verify";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const INSTANCE = "/api/orders/recover";
const NO_STORE = { "cache-control": "no-store" } as const;

function problem(error: unknown): Response {
  let response: Response;
  if (error instanceof BusinessError) {
    response = toProblemResponse(error, { instance: INSTANCE });
  } else {
    const unavailable = new BusinessError(INTERNAL_ERROR);
    console.error("orders recover route failed", {
      correlationId: unavailable.correlationId,
      error,
    });
    response = toProblemResponse(unavailable, { instance: INSTANCE });
  }
  response.headers.set("cache-control", "no-store");
  return response;
}

function invalidBody(): Response {
  const response = toProblemResponse(new BusinessError(VALIDATION_FAILED), {
    instance: INSTANCE,
  });
  response.headers.set("cache-control", "no-store");
  return response;
}

/**
 * `POST /api/orders/recover` — recuperar pedidos de invitado (AC-SF-19).
 * Turnstile → rate limit 5/h → lista (posiblemente vacía). Nunca revela si el
 * email existe: el mismo `200` para todos.
 */
export async function POST(request: Request): Promise<Response> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return invalidBody();
  }

  const parsed = recoverRequestSchema.safeParse(raw);
  if (!parsed.success) return invalidBody();

  try {
    const ip = resolveClientIp(request) ?? "unknown";
    await createTurnstileCaptchaPort().verify({
      token: parsed.data.captchaToken,
      remoteIp: ip === "unknown" ? null : ip,
    });
    assertRateLimit(CHECKOUT_RL.recoverIp(ip));

    const orders = await recoverOrdersByGuestEmail(getPool(), parsed.data.email);
    return Response.json({ data: { orders } }, { status: 200, headers: NO_STORE });
  } catch (error) {
    return problem(error);
  }
}
