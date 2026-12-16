import { getPool } from "../../../../../lib/db/pool";
import { requestIdsFromRequest } from "../../../../../lib/errors/correlation";
import { VALIDATION_FAILED } from "../../../../../lib/errors/codes";
import { BusinessError } from "../../../../../lib/errors/problem";
import {
  requestProblemResponse,
  withRequestCorrelation,
} from "../../../../../lib/errors/route-response";
import { resolveClientIp } from "../../../../../lib/net/client-ip";
import { paymentRequestSchema } from "../../../../../features/checkout/lib/contract";
import { startOrderPayment } from "../../../../../features/checkout/lib/order-payment";
import {
  assertRateLimit,
  CHECKOUT_RL,
} from "../../../../../features/checkout/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const INSTANCE = "/api/orders/[token]/payment";
const NO_STORE = { "cache-control": "no-store" } as const;

function problem(error: unknown, request: Request): Response {
  return requestProblemResponse({
    error,
    request,
    instance: INSTANCE,
    event: "orders.payment.failed",
    headers: { "cache-control": "no-store" },
  });
}

function invalidBody(request: Request): Response {
  return requestProblemResponse({
    error: new BusinessError(VALIDATION_FAILED),
    request,
    instance: INSTANCE,
    event: "orders.payment.failed",
    headers: { "cache-control": "no-store" },
  });
}

/**
 * `POST /api/orders/[token]/payment` — start/retry (AC-SF-12, AC-SF-30).
 * Se dispara desde `/pedido/[token]` o el QR vencido; el token va en el path.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ token: string }> },
): Promise<Response> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return invalidBody(request);
  }

  const parsed = paymentRequestSchema.safeParse(raw);
  if (!parsed.success) {
    return invalidBody(request);
  }

  try {
    const { token } = await context.params;
    const ip = resolveClientIp(request) ?? "unknown";
    assertRateLimit(CHECKOUT_RL.pollIp(ip));

    const data = await startOrderPayment(
      { pool: getPool() },
      {
        token,
        methodCode: parsed.data.methodCode,
        correlationId: requestIdsFromRequest(request).correlationId,
      },
    );
    return withRequestCorrelation(
      Response.json({ data }, { status: 200, headers: NO_STORE }),
      request,
    );
  } catch (error) {
    return problem(error, request);
  }
}
