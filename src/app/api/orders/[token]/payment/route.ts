import { getPool } from "../../../../../lib/db/pool";
import { newCorrelationId } from "../../../../../lib/errors/correlation";
import {
  INTERNAL_ERROR,
  VALIDATION_FAILED,
} from "../../../../../lib/errors/codes";
import {
  BusinessError,
  toProblemResponse,
} from "../../../../../lib/errors/problem";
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

function problem(error: unknown): Response {
  let response: Response;
  if (error instanceof BusinessError) {
    response = toProblemResponse(error, { instance: INSTANCE });
  } else {
    const unavailable = new BusinessError(INTERNAL_ERROR);
    console.error("orders payment route failed", {
      correlationId: unavailable.correlationId,
      error,
    });
    response = toProblemResponse(unavailable, { instance: INSTANCE });
  }
  response.headers.set("cache-control", "no-store");
  return response;
}

/**
 * `POST /api/orders/[token]/payment` — start/retry (AC-SF-12, AC-SF-30).
 * Se dispara desde `/pedido/[token]` o el QR vencido; el token va en el path.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ token: string }> },
): Promise<Response> {
  const { token } = await context.params;

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    const invalid = toProblemResponse(new BusinessError(VALIDATION_FAILED), {
      instance: INSTANCE,
    });
    invalid.headers.set("cache-control", "no-store");
    return invalid;
  }

  const parsed = paymentRequestSchema.safeParse(raw);
  if (!parsed.success) {
    const invalid = toProblemResponse(new BusinessError(VALIDATION_FAILED), {
      instance: INSTANCE,
    });
    invalid.headers.set("cache-control", "no-store");
    return invalid;
  }

  try {
    const ip = resolveClientIp(request) ?? "unknown";
    assertRateLimit(CHECKOUT_RL.pollIp(ip));

    const data = await startOrderPayment(
      { pool: getPool() },
      {
        token,
        methodCode: parsed.data.methodCode,
        correlationId: newCorrelationId(),
      },
    );
    return Response.json({ data }, { status: 200, headers: NO_STORE });
  } catch (error) {
    return problem(error);
  }
}
