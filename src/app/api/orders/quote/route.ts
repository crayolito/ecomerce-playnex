import { getPool } from "../../../../lib/db/pool";
import {
  INTERNAL_ERROR,
  VALIDATION_FAILED,
} from "../../../../lib/errors/codes";
import {
  BusinessError,
  toProblemResponse,
} from "../../../../lib/errors/problem";
import { resolveClientIp } from "../../../../lib/net/client-ip";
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

function problem(error: unknown): Response {
  let response: Response;
  if (error instanceof BusinessError) {
    response = toProblemResponse(error, { instance: INSTANCE });
  } else {
    const unavailable = new BusinessError(INTERNAL_ERROR);
    console.error("orders quote route failed", {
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
 * `POST /api/orders/quote` — solo lectura (AC-SF-05): total del servidor,
 * cero escrituras. Mass assignment: el schema descarta campos no declarados.
 */
export async function POST(request: Request): Promise<Response> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return validationProblem({ _: ["invalid_json"] });
  }

  const parsed = quoteRequestSchema.safeParse(raw);
  if (!parsed.success) {
    const fields: Record<string, string[]> = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path.length > 0 ? issue.path.join(".") : "_";
      (fields[key] ??= []).push(issue.code);
    }
    return validationProblem(fields);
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
      },
    );
    return Response.json({ data }, { status: 200, headers: NO_STORE });
  } catch (error) {
    return problem(error);
  }
}
