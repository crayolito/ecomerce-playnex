import { getPool } from "../../../../lib/db/pool";
import { VALIDATION_FAILED } from "../../../../lib/errors/codes";
import { BusinessError } from "../../../../lib/errors/problem";
import {
  requestProblemResponse,
  withRequestCorrelation,
} from "../../../../lib/errors/route-response";
import { resolveClientIp } from "../../../../lib/net/client-ip";
import { recoverRequestSchema } from "../../../../features/checkout/lib/contract";
import { recoverOrdersByGuestEmail } from "../../../../features/checkout/lib/order-access";
import { readCurrencyPreference } from "../../../../lib/currency/read-currency";
import {
  assertRateLimit,
  CHECKOUT_RL,
} from "../../../../features/checkout/lib/rate-limit";
import { createTurnstileCaptchaPort } from "../../../../features/checkout/lib/turnstile/verify";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const INSTANCE = "/api/orders/recover";
const NO_STORE = { "cache-control": "no-store" } as const;

function problem(error: unknown, request: Request): Response {
  return requestProblemResponse({
    error,
    request,
    instance: INSTANCE,
    event: "orders.recover.failed",
    headers: { "cache-control": "no-store" },
  });
}

function invalidBody(request: Request): Response {
  return requestProblemResponse({
    error: new BusinessError(VALIDATION_FAILED),
    request,
    instance: INSTANCE,
    event: "orders.recover.failed",
    headers: { "cache-control": "no-store" },
  });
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
    return invalidBody(request);
  }

  const parsed = recoverRequestSchema.safeParse(raw);
  if (!parsed.success) return invalidBody(request);

  try {
    const ip = resolveClientIp(request) ?? "unknown";
    await createTurnstileCaptchaPort().verify({
      token: parsed.data.captchaToken,
      remoteIp: ip === "unknown" ? null : ip,
    });
    assertRateLimit(CHECKOUT_RL.recoverIp(ip));

    const viewCurrency = await readCurrencyPreference();
    const orders = await recoverOrdersByGuestEmail(getPool(), parsed.data.email, viewCurrency);
    return withRequestCorrelation(
      Response.json({ data: { orders } }, { status: 200, headers: NO_STORE }),
      request,
    );
  } catch (error) {
    return problem(error, request);
  }
}
