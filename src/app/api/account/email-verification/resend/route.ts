import { resolveClientIp } from "../../../../../lib/net/client-ip";
import { getPool } from "../../../../../lib/db/pool";
import { BusinessError } from "../../../../../lib/errors/problem";
import { UNAUTHENTICATED } from "../../../../../lib/errors/codes";
import { requestIdsFromRequest } from "../../../../../lib/errors/correlation";
import {
  toProblemResponseForRequest,
  withRequestCorrelation,
} from "../../../../../lib/errors/route-response";
import { getSession } from "../../../../../lib/session/get-session";
import { resendEmailVerification } from "../../../../../features/cuenta/application/email-verification";
import { logSecurityEvent } from "../../../../../lib/account/security-log";

export const runtime = "nodejs";

const INSTANCE = "/api/account/email-verification/resend";

function jsonNoStore(
  request: Request,
  body: unknown,
  status = 200,
): Response {
  return withRequestCorrelation(
    Response.json(body, {
      status,
      headers: { "Cache-Control": "no-store" },
    }),
    request,
  );
}

/**
 * Reenvío del correo de verificación (AC-V2/V8): requiere sesión y usa el correo
 * del usuario de la sesión — nunca un email del body. Rate limit dentro del UC.
 */
export async function POST(req: Request): Promise<Response> {
  const ip = resolveClientIp(req);
  const session = await getSession({ pool: getPool() });
  if (!session) {
    logSecurityEvent({
      type: "authz_denied",
      correlationId: requestIdsFromRequest(req).correlationId,
      userId: null,
      ip,
      outcome: "denied",
    });
    return toProblemResponseForRequest({
      error: new BusinessError(UNAUTHENTICATED),
      request: req,
      instance: INSTANCE,
      event: "account.email_verification.resend.failed",
    });
  }

  try {
    const result = await resendEmailVerification({
      userId: session.userId,
      ip,
      correlationId: requestIdsFromRequest(req).correlationId,
    });
    return jsonNoStore(req, { data: result });
  } catch (error) {
    return toProblemResponseForRequest({
      error,
      request: req,
      instance: INSTANCE,
      event: "account.email_verification.resend.failed",
    });
  }
}
