import { getPool } from "../../../../../lib/db/pool";
import { INTERNAL_ERROR } from "../../../../../lib/errors/codes";
import {
  BusinessError,
  toProblemResponse,
} from "../../../../../lib/errors/problem";
import { resolveClientIp } from "../../../../../lib/net/client-ip";
import { getOrderByAccessToken } from "../../../../../features/checkout/lib/order-access";
import {
  readRepurchaseLines,
  resolveRepurchaseCurrency,
} from "../../../../../features/checkout/lib/repurchase";
import {
  assertRateLimit,
  CHECKOUT_RL,
} from "../../../../../features/checkout/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const INSTANCE = "/api/orders/[token]/repurchase";

const PRIVACY_HEADERS = {
  "cache-control": "no-store",
  "referrer-policy": "no-referrer",
  "x-robots-tag": "noindex",
} as const;

function problem(error: unknown): Response {
  let response: Response;
  if (error instanceof BusinessError) {
    response = toProblemResponse(error, { instance: INSTANCE });
  } else {
    const unavailable = new BusinessError(INTERNAL_ERROR);
    console.error("order repurchase route failed", {
      correlationId: unavailable.correlationId,
      error,
    });
    response = toProblemResponse(unavailable, { instance: INSTANCE });
  }
  for (const [key, value] of Object.entries(PRIVACY_HEADERS)) {
    response.headers.set(key, value);
  }
  return response;
}

/**
 * `GET /api/orders/[token]/repurchase` — lectura pura de líneas para volver a
 * comprar un pedido (AC-R3-2). Token-auth; nunca escribe stock, pagos ni pedidos.
 */
export async function GET(
  request: Request,
  context: { params: Promise<{ token: string }> },
): Promise<Response> {
  const { token } = await context.params;

  try {
    const ip = resolveClientIp(request) ?? "unknown";
    assertRateLimit(CHECKOUT_RL.repurchaseIp(ip));

    const db = getPool();
    const order = await getOrderByAccessToken(db, token);
    const currency = await resolveRepurchaseCurrency(request, db);
    const data = await readRepurchaseLines(db, order.orderId, currency);
    return Response.json(
      { data },
      { status: 200, headers: PRIVACY_HEADERS },
    );
  } catch (error) {
    return problem(error);
  }
}
