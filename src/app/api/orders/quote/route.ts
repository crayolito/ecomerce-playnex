import { getPool } from "../../../../lib/db/pool";
import { VALIDATION_FAILED } from "../../../../lib/errors/codes";
import { BusinessError } from "../../../../lib/errors/problem";
import {
  requestProblemResponse,
  withRequestCorrelation,
} from "../../../../lib/errors/route-response";
import { resolveClientIp } from "../../../../lib/net/client-ip";
import { priceRegionFromRequest } from "../../../../lib/currency/request-geo";
import { getSession } from "../../../../lib/session/get-session";
import { quoteRequestSchema } from "../../../../features/checkout/lib/contract";
import { quoteOrder } from "../../../../features/checkout/lib/quote-order";
import {
  assertRateLimit,
  CHECKOUT_RL,
} from "../../../../features/checkout/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const INSTANCE = "/api/orders/quote";
const NO_STORE = { "cache-control": "no-store" } as const;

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
    event: "orders.quote.failed",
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
    event: "orders.quote.failed",
    headers: { "cache-control": "no-store" },
  });
}

/**
 * `POST /api/orders/quote` — solo lectura (AC-SF-05): total del servidor,
 * cero escrituras. Mass assignment: el schema descarta campos no declarados.
 */
export async function POST(request: Request): Promise<Response> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return validationProblem({ _: ["invalid_json"] }, request);
  }

  const parsed = quoteRequestSchema.safeParse(raw);
  if (!parsed.success) {
    const fields: Record<string, string[]> = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path.length > 0 ? issue.path.join(".") : "_";
      (fields[key] ??= []).push(issue.code);
    }
    return validationProblem(fields, request);
  }

  try {
    const ip = resolveClientIp(request) ?? "unknown";
    assertRateLimit(CHECKOUT_RL.quoteIp(ip));

    const session = await getSession();
    const data = await quoteOrder(
      { pool: getPool() },
      {
        lines: parsed.data.lines,
        currency: parsed.data.currency,
        session,
        region: priceRegionFromRequest(request),
      },
    );
    return withRequestCorrelation(
      Response.json({ data }, { status: 200, headers: NO_STORE }),
      request,
    );
  } catch (error) {
    return problem(error, request);
  }
}
