import { getPool } from "../../../../lib/db/pool";
import {
  requestProblemResponse,
  withRequestCorrelation,
} from "../../../../lib/errors/route-response";
import { resolveClientIp } from "../../../../lib/net/client-ip";
import { getOrderDeliveryView } from "../../../../features/entrega/application/get-order-delivery-view";
import { readOrderState } from "../../../../features/checkout/lib/order-read";
import { readCurrencyPreference } from "../../../../lib/currency/read-currency";
import {
  assertRateLimit,
  CHECKOUT_RL,
} from "../../../../features/checkout/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const INSTANCE = "/api/orders/[token]";

function problem(error: unknown, request: Request): Response {
  return requestProblemResponse({
    error,
    request,
    instance: INSTANCE,
    event: "orders.read.failed",
    headers: {
      "cache-control": "no-store",
      "referrer-policy": "no-referrer",
    },
  });
}

/**
 * `GET /api/orders/[token]` — lectura por token (AC-SF-15/AC-SF-17).
 * Token desconocido/malformado → `404 ORDER_NOT_FOUND` genérico, sin distinguir casos.
 */
export async function GET(
  request: Request,
  context: { params: Promise<{ token: string }> },
): Promise<Response> {
  try {
    const { token } = await context.params;
    const ip = resolveClientIp(request) ?? "unknown";
    assertRateLimit(CHECKOUT_RL.pollIp(ip));

    const viewCurrency = await readCurrencyPreference();
    const data = await readOrderState({
      db: getPool(),
      delivery: { getOrderDeliveryView },
      token,
      viewCurrency,
    });
    return withRequestCorrelation(
      Response.json(
        { data },
        {
          status: 200,
          headers: {
            "cache-control": "no-store",
            "referrer-policy": "no-referrer",
          },
        },
      ),
      request,
    );
  } catch (error) {
    return problem(error, request);
  }
}
