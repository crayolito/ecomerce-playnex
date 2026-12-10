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
import { linkOrderForSession } from "../../../../../features/checkout/lib/link-order";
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
 * Sin sesión → `401 UNAUTHENTICATED`; con sesión cuyo `emailVerified` del
 * read-model de Cuenta es `false` (o la cuenta no existe) → `403
 * EMAIL_NOT_VERIFIED` (fail-closed); verificado → `200 { linked: true }`.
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
    await linkOrderForSession({ db: pool, token, session });
    return Response.json({ data: { linked: true } }, { status: 200, headers: NO_STORE });
  } catch (error) {
    return problem(error);
  }}
