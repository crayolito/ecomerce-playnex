import { getPool } from "../../../../../lib/db/pool";
import {
  INTERNAL_ERROR,
  UNAUTHENTICATED,
} from "../../../../../lib/errors/codes";
import {
  BusinessError,
  toProblemResponse,
} from "../../../../../lib/errors/problem";
import { getSession } from "../../../../../lib/session/get-session";
import {
  getOrderByAccessToken,
  linkGuestOrderToUser,
} from "../../../../../features/checkout/lib/order-access";
import {
  assertRateLimit,
  CHECKOUT_RL,
} from "../../../../../features/checkout/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const INSTANCE = "/api/orders/[token]/link";
const NO_STORE = { "cache-control": "no-store" } as const;

function problem(error: unknown): Response {
  let response: Response;
  if (error instanceof BusinessError) {
    response = toProblemResponse(error, { instance: INSTANCE });
  } else {
    const unavailable = new BusinessError(INTERNAL_ERROR);
    console.error("orders link route failed", {
      correlationId: unavailable.correlationId,
      error,
    });
    response = toProblemResponse(unavailable, { instance: INSTANCE });
  }
  response.headers.set("cache-control", "no-store");
  return response;
}

/**
 * `POST /api/orders/[token]/link` — vincular pedido de invitado a la cuenta (AC-SF-21).
 * Sin sesión → `401 UNAUTHENTICATED`; con sesión sin email verificado → `403
 * EMAIL_NOT_VERIFIED` (fail-closed hasta que Acceso exponga el flag).
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ token: string }> },
): Promise<Response> {
  void request;
  const { token } = await context.params;

  try {
    const session = await getSession();
    if (session === null) throw new BusinessError(UNAUTHENTICATED);

    assertRateLimit(CHECKOUT_RL.linkUser(session.userId));

    const pool = getPool();
    const order = await getOrderByAccessToken(pool, token);
    await linkGuestOrderToUser({
      db: pool,
      orderId: order.orderId,
      session,
      // Acceso todavía no expone el flag verificado: se trata como no verificado.
      emailVerified: false,
    });
    return Response.json({ data: { linked: true } }, { status: 200, headers: NO_STORE });
  } catch (error) {
    return problem(error);
  }
}
