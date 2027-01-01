import { getPool } from "../../../lib/db/pool";
import { requestIdsFromRequest } from "../../../lib/errors/correlation";
import { VALIDATION_FAILED } from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import {
  requestProblemResponse,
  withRequestCorrelation,
} from "../../../lib/errors/route-response";
import { resolveClientIp } from "../../../lib/net/client-ip";
import { priceRegionFromRequest } from "../../../lib/currency/request-geo";
import { getSession } from "../../../lib/session/get-session";
import { createOrderRequestSchema } from "../../../features/checkout/lib/contract";
import { createOrder } from "../../../features/checkout/lib/create-order";
import { assertPublishedLegalContract } from "../../../features/checkout/lib/legal-contract-server";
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

function problem(error: unknown, request: Request): Response {
  return requestProblemResponse({
    error,
    request,
    instance: INSTANCE,
    event: "orders.create.failed",
    headers: { "cache-control": "no-store" },
  });
}

function validationProblem(
  fields: Record<string, string[]>,
  request: Request,
): Response {
  return requestProblemResponse({
    error: new ValidationError(fields),
    request,
    instance: INSTANCE,
    event: "orders.create.failed",
    headers: { "cache-control": "no-store" },
  });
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
    return validationProblem({ _: ["invalid_json"] }, request);
  }

  const parsed = createOrderRequestSchema.safeParse(raw);
  if (!parsed.success) {
    const fields: Record<string, string[]> = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path.length > 0 ? issue.path.join(".") : "_";
      (fields[key] ??= []).push(issue.code);
    }
    return validationProblem(fields, request);
  }

  const idempotencyKey = (request.headers.get(IDEMPOTENCY_KEY_HEADER) ?? "").trim();
  if (idempotencyKey === "" || idempotencyKey.length > IDEMPOTENCY_KEY_MAX) {
    return validationProblem({
      [IDEMPOTENCY_KEY_HEADER]: ["missing_or_invalid"],
    }, request);
  }

  try {
    const ip = resolveClientIp(request) ?? "unknown";
    assertRateLimit(CHECKOUT_RL.createIp(ip));

    const session = await getSession();
    const pool = getPool();
    await assertPublishedLegalContract(pool);
    const data = await createOrder(
      {
        lines: parsed.data.lines,
        currency: parsed.data.currency,
        methodCode: parsed.data.methodCode,
        guestEmail: parsed.data.guestEmail ?? null,
        captchaToken: parsed.data.captchaToken ?? null,
        idempotencyKey,
        session,
        region: priceRegionFromRequest(request),
        correlationId: requestIdsFromRequest(request).correlationId,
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
    return withRequestCorrelation(
      Response.json({ data }, { status: 201, headers: NO_STORE }),
      request,
    );
  } catch (error) {
    return problem(error, request);
  }
}
