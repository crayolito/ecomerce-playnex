import { getPool } from "../../../../lib/db/pool";
import { INTERNAL_ERROR } from "../../../../lib/errors/codes";
import {
  BusinessError,
  toProblemResponse,
} from "../../../../lib/errors/problem";
import { resolveClientIp } from "../../../../lib/net/client-ip";
import { getOrderDeliveryView } from "../../../../features/entrega/application/get-order-delivery-view";
import { readOrderState } from "../../../../features/checkout/lib/order-read";
import {
  assertRateLimit,
  CHECKOUT_RL,
} from "../../../../features/checkout/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const INSTANCE = "/api/orders/[token]";

function problem(error: unknown): Response {
  let response: Response;
  if (error instanceof BusinessError) {
    response = toProblemResponse(error, { instance: INSTANCE });
  } else {
    const unavailable = new BusinessError(INTERNAL_ERROR);
    console.error("orders read route failed", {
      correlationId: unavailable.correlationId,
      error,
    });
    response = toProblemResponse(unavailable, { instance: INSTANCE });
  }
  response.headers.set("cache-control", "no-store");
  response.headers.set("referrer-policy", "no-referrer");
  return response;
}

/**
 * `GET /api/orders/[token]` — lectura por token (AC-SF-15/AC-SF-17).
 * Token desconocido/malformado → `404 ORDER_NOT_FOUND` genérico, sin distinguir casos.
 */
export async function GET(
  request: Request,
  context: { params: Promise<{ token: string }> },
): Promise<Response> {
  const { token } = await context.params;

  try {
    const ip = resolveClientIp(request) ?? "unknown";
    assertRateLimit(CHECKOUT_RL.pollIp(ip));

    const data = await readOrderState({
      db: getPool(),
      delivery: { getOrderDeliveryView },
      token,
    });
    return Response.json(
      { data },
      {
        status: 200,
        headers: {
          "cache-control": "no-store",
          "referrer-policy": "no-referrer",
        },
      },
    );
  } catch (error) {
    return problem(error);
  }
}
