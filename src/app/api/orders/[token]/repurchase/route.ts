import { getPool } from "../../../../../lib/db/pool";
import {
  requestProblemResponse,
  withRequestCorrelation,
} from "../../../../../lib/errors/route-response";
import { resolveClientIp } from "../../../../../lib/net/client-ip";
import { priceRegionFromRequest } from "../../../../../lib/currency/request-geo";
import { getOrderByAccessToken } from "../../../../../features/checkout/lib/order-access";
import {
  readRepurchaseLines,
  resolveRepurchaseCurrency,
  resolveRepurchaseSession,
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

function problem(error: unknown, request: Request): Response {
  return requestProblemResponse({
    error,
    request,
    instance: INSTANCE,
    event: "orders.repurchase.failed",
    headers: PRIVACY_HEADERS,
  });
}

/**
 * `GET /api/orders/[token]/repurchase` — lectura pura de líneas para volver a
 * comprar un pedido (AC-R3-2). Token-auth; nunca escribe stock, pagos ni pedidos.
 */
export async function GET(
  request: Request,
  context: { params: Promise<{ token: string }> },
): Promise<Response> {
  try {
    const { token } = await context.params;
    const ip = resolveClientIp(request) ?? "unknown";
    assertRateLimit(CHECKOUT_RL.repurchaseIp(ip));

    const db = getPool();
    const order = await getOrderByAccessToken(db, token);
    const currency = await resolveRepurchaseCurrency(request, db);
    const data = await readRepurchaseLines(db, order.orderId, currency, {
      region: priceRegionFromRequest(request),
      session: await resolveRepurchaseSession(request),
    });
    return withRequestCorrelation(
      Response.json(
        { data },
        { status: 200, headers: PRIVACY_HEADERS },
      ),
      request,
    );
  } catch (error) {
    return problem(error, request);
  }
}
