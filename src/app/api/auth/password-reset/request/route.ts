import { z } from "zod";
import { resolveClientIp } from "../../../../../lib/net/client-ip";
import { BusinessError } from "../../../../../lib/errors/problem";
import { VALIDATION_FAILED } from "../../../../../lib/errors/codes";
import {
  toProblemResponseForRequest,
  withRequestCorrelation,
} from "../../../../../lib/errors/route-response";
import { requestIdsFromRequest } from "../../../../../lib/errors/correlation";
import { requestPasswordReset } from "../../../../../features/cuenta/application/password-reset";

export const runtime = "nodejs";

const INSTANCE = "/api/auth/password-reset/request";

const BodySchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  turnstileToken: z.string().trim().min(1).max(2048),
});

/**
 * Solicitud de recuperación (AC-R1/R2/R8): misma respuesta para cuenta
 * inexistente, suspendida o borrada. Turnstile y rate limit dentro del UC.
 */
export async function POST(req: Request): Promise<Response> {
  const ip = resolveClientIp(req);
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return toProblemResponseForRequest({
      error: new BusinessError(VALIDATION_FAILED, "Body inválido"),
      request: req,
      instance: INSTANCE,
      event: "auth.password_reset.request.failed",
    });
  }
  const parsed = BodySchema.safeParse(body);
  if (!parsed.success) {
    return toProblemResponseForRequest({
      error: new BusinessError(VALIDATION_FAILED, "Datos inválidos", undefined, {
        email: ["invalid"],
        turnstileToken: ["invalid"],
      }),
      request: req,
      instance: INSTANCE,
      event: "auth.password_reset.request.failed",
    });
  }

  try {
    await requestPasswordReset({
      ...parsed.data,
      ip,
      correlationId: requestIdsFromRequest(req).correlationId,
    });
    return withRequestCorrelation(
      Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } }),
      req,
    );
  } catch (error) {
    return toProblemResponseForRequest({
      error,
      request: req,
      instance: INSTANCE,
      event: "auth.password_reset.request.failed",
    });
  }
}
