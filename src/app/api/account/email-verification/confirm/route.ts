import { resolveClientIp } from "../../../../../lib/net/client-ip";
import { BusinessError } from "../../../../../lib/errors/problem";
import { VALIDATION_FAILED } from "../../../../../lib/errors/codes";
import {
  toProblemResponseForRequest,
  withRequestCorrelation,
} from "../../../../../lib/errors/route-response";
import { requestIdsFromRequest } from "../../../../../lib/errors/correlation";
import { confirmEmailVerification } from "../../../../../features/cuenta/application/email-verification";

export const runtime = "nodejs";

const INSTANCE = "/api/account/email-verification/confirm";

/**
 * Confirmación pública del correo (AC-V3/V4/V5): POST explícito, nunca GET, para
 * que un escáner de enlaces no consuma el token. Respuesta sin caché.
 */
export async function POST(req: Request): Promise<Response> {
  const ip = resolveClientIp(req);
  let token: unknown;
  try {
    const body = (await req.json()) as { token?: unknown };
    token = body.token;
  } catch {
    return toProblemResponseForRequest({
      error: new BusinessError(VALIDATION_FAILED, "Body inválido"),
      request: req,
      instance: INSTANCE,
      event: "account.email_verification.confirm.failed",
    });
  }
  if (typeof token !== "string" || token.trim().length === 0 || token.length > 512) {
    return toProblemResponseForRequest({
      error: new BusinessError(VALIDATION_FAILED, "Token requerido", undefined, { token: ["required"] }),
      request: req,
      instance: INSTANCE,
      event: "account.email_verification.confirm.failed",
    });
  }

  try {
    const result = await confirmEmailVerification({
      token: token.trim(),
      ip,
      correlationId: requestIdsFromRequest(req).correlationId,
    });
    return withRequestCorrelation(
      Response.json(
        { data: result },
        { headers: { "Cache-Control": "no-store" } },
      ),
      req,
    );
  } catch (error) {
    return toProblemResponseForRequest({
      error,
      request: req,
      instance: INSTANCE,
      event: "account.email_verification.confirm.failed",
    });
  }
}
