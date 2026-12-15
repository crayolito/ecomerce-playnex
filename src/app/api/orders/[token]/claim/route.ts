import { getPool } from "../../../../../lib/db/pool";
import { VALIDATION_FAILED } from "../../../../../lib/errors/codes";
import { BusinessError } from "../../../../../lib/errors/problem";
import {
  requestProblemResponse,
  withRequestCorrelation,
} from "../../../../../lib/errors/route-response";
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

function problem(error: unknown, request: Request): Response {
  return requestProblemResponse({
    error,
    request,
    instance: INSTANCE,
    event: "orders.claim.failed",
    headers: { "cache-control": "no-store" },
  });
}

function invalidBody(request: Request): Response {
  return requestProblemResponse({
    error: new BusinessError(VALIDATION_FAILED),
    request,
    instance: INSTANCE,
    event: "orders.claim.failed",
    headers: { "cache-control": "no-store" },
  });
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
  let raw: unknown = {};
  try {
    const body = await request.text();
    raw = body.trim() === "" ? {} : JSON.parse(body);
  } catch {
    return invalidBody(request);
  }

  const parsed = claimRequestSchema.safeParse(raw);
  if (!parsed.success) {
    return invalidBody(request);
  }

  try {
    const { token } = await context.params;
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
    return withRequestCorrelation(
      Response.json({ data }, { status: 200, headers: NO_STORE }),
      request,
    );
  } catch (error) {
    return problem(error, request);
  }
}
