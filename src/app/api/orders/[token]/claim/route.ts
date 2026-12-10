import { getPool } from "../../../../../lib/db/pool";
import {
  INTERNAL_ERROR,
  VALIDATION_FAILED,
} from "../../../../../lib/errors/codes";
import {
  BusinessError,
  toProblemResponse,
} from "../../../../../lib/errors/problem";
import { resolveClientIp } from "../../../../../lib/net/client-ip";
import { getSession } from "../../../../../lib/session/get-session";
import { claimRequestSchema } from "../../../../../features/checkout/lib/contract";
import {
  claimOrderIssue,
  getOrderByAccessToken,
} from "../../../../../features/checkout/lib/order-access";
import {
  assertRateLimit,
  CHECKOUT_RL,
} from "../../../../../features/checkout/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const INSTANCE = "/api/orders/[token]/claim";
const NO_STORE = { "cache-control": "no-store" } as const;

function problem(error: unknown): Response {
  let response: Response;
  if (error instanceof BusinessError) {
    response = toProblemResponse(error, { instance: INSTANCE });
  } else {
    const unavailable = new BusinessError(INTERNAL_ERROR);
    console.error("orders claim route failed", {
      correlationId: unavailable.correlationId,
      error,
    });
    response = toProblemResponse(unavailable, { instance: INSTANCE });
  }
  response.headers.set("cache-control", "no-store");
  return response;
}

/**
 * `POST /api/orders/[token]/claim` — abrir solicitud sobre el pedido (AC-SF-20).
 * Sesión dueña o email de invitado exacto; cualquier otro caso es `404 ORDER_NOT_FOUND`
 * (mismo código que "no existe", sin filtrar datos ni existencia).
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ token: string }> },
): Promise<Response> {
  const { token } = await context.params;

  let raw: unknown = {};
  try {
    const body = await request.text();
    raw = body.trim() === "" ? {} : JSON.parse(body);
  } catch {
    const invalid = toProblemResponse(new BusinessError(VALIDATION_FAILED), {
      instance: INSTANCE,
    });
    invalid.headers.set("cache-control", "no-store");
    return invalid;
  }

  const parsed = claimRequestSchema.safeParse(raw);
  if (!parsed.success) {
    const invalid = toProblemResponse(new BusinessError(VALIDATION_FAILED), {
      instance: INSTANCE,
    });
    invalid.headers.set("cache-control", "no-store");
    return invalid;
  }

  try {
    const ip = resolveClientIp(request) ?? "unknown";
    assertRateLimit(CHECKOUT_RL.claimIp(ip));

    const pool = getPool();
    const session = await getSession();
    // Resolver por token primero: el `orderId` es la única entrada de `claimOrderIssue`.
    const order = await getOrderByAccessToken(pool, token);
    const data = await claimOrderIssue({
      db: pool,
      orderId: order.orderId,
      session,
      guestEmail: parsed.data.guestEmail ?? null,
    });
    return Response.json({ data }, { status: 200, headers: NO_STORE });
  } catch (error) {
    return problem(error);
  }
}
