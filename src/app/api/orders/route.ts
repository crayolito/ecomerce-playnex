import { getPool } from "../../../lib/db/pool";
import { newCorrelationId } from "../../../lib/errors/correlation";
import {
  INTERNAL_ERROR,
  VALIDATION_FAILED,
} from "../../../lib/errors/codes";
import {
  BusinessError,
  toProblemResponse,
} from "../../../lib/errors/problem";
import { resolveClientIp } from "../../../lib/net/client-ip";
import { getSession } from "../../../lib/session/get-session";
import { createOrderRequestSchema } from "../../../features/checkout/lib/contract";
import { createOrder } from "../../../features/checkout/lib/create-order";
import {
  assertRateLimit,
  CHECKOUT_RL,
} from "../../../features/checkout/lib/rate-limit";
import { createTurnstileCaptchaPort } from "../../../features/checkout/lib/turnstile/verify";
import { loadOrderCurrencyRail } from "../../../features/checkout/lib/order-currency-rail";
import { createStartPaymentPort } from "../../../features/payments/lib/start-payment";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const INSTANCE = "/api/orders";
const NO_STORE = { "cache-control": "no-store" } as const;
const IDEMPOTENCY_KEY_HEADER = "idempotency-key";
const IDEMPOTENCY_KEY_MAX = 128;

class ValidationError extends BusinessError {
  readonly fields: Record<string, string[]>;
  constructor(fields: Record<string, string[]>) {
    super(VALIDATION_FAILED);
    this.fields = fields;
  }
}

function problem(error: unknown): Response {
  let response: Response;
  if (error instanceof BusinessError) {
    response = toProblemResponse(error, { instance: INSTANCE });
  } else {
    const unavailable = new BusinessError(INTERNAL_ERROR);
    console.error("orders create route failed", {
      correlationId: unavailable.correlationId,
      error,
    });
    response = toProblemResponse(unavailable, { instance: INSTANCE });
  }
  response.headers.set("cache-control", "no-store");
  return response;
}

function validationProblem(fields: Record<string, string[]>): Response {
  const response = toProblemResponse(new ValidationError(fields), {
    instance: INSTANCE,
  });
  response.headers.set("cache-control", "no-store");
  return response;
}

/**
 * `POST /api/orders` — borde de dinero (AC-SF-07/08/09/10/11/30).
 * Sin TX propia: `createOrder` abre/cierra la suya y llama StartPayment post-commit.
 */
export async function POST(request: Request): Promise<Response> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return validationProblem({ _: ["invalid_json"] });
  }

  const parsed = createOrderRequestSchema.safeParse(raw);
  if (!parsed.success) {
    const fields: Record<string, string[]> = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path.length > 0 ? issue.path.join(".") : "_";
      (fields[key] ??= []).push(issue.code);
    }
    return validationProblem(fields);
  }

  const idempotencyKey = (request.headers.get(IDEMPOTENCY_KEY_HEADER) ?? "").trim();
  if (idempotencyKey === "" || idempotencyKey.length > IDEMPOTENCY_KEY_MAX) {
    return validationProblem({
      [IDEMPOTENCY_KEY_HEADER]: ["missing_or_invalid"],
    });
  }

  try {
    const ip = resolveClientIp(request) ?? "unknown";
    assertRateLimit(CHECKOUT_RL.createIp(ip));

    const session = await getSession();
    const pool = getPool();
    const data = await createOrder(
      {
        lines: parsed.data.lines,
        currency: parsed.data.currency,
        methodCode: parsed.data.methodCode,
        guestEmail: parsed.data.guestEmail ?? null,
        captchaToken: parsed.data.captchaToken ?? null,
        idempotencyKey,
        session,
        correlationId: newCorrelationId(),
        clientIp: resolveClientIp(request),
        deviceFingerprintHeader: request.headers.get("x-device-fingerprint"),
      },
      {
        pool,
        startPayment: createStartPaymentPort({ pool }),
        captcha: createTurnstileCaptchaPort(),
        currencyRail: { load: loadOrderCurrencyRail },
      },
    );
    return Response.json({ data }, { status: 201, headers: NO_STORE });
  } catch (error) {
    return problem(error);
  }
}
