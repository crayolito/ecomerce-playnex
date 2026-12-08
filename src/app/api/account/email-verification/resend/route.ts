import { resolveClientIp } from "../../../../../lib/net/client-ip";
import { getPool } from "../../../../../lib/db/pool";
import { BusinessError, toProblemResponse } from "../../../../../lib/errors/problem";
import { UNAUTHENTICATED } from "../../../../../lib/errors/codes";
import { newCorrelationId } from "../../../../../lib/errors/correlation";
import { getSession } from "../../../../../lib/session/get-session";
import { resendEmailVerification } from "../../../../../features/cuenta/application/email-verification";
import { logSecurityEvent } from "../../../../../lib/account/security-log";

export const runtime = "nodejs";

const INSTANCE = "/api/account/email-verification/resend";

function jsonNoStore(body: unknown, status = 200): Response {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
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
      correlationId: newCorrelationId(),
      userId: null,
      ip,
      outcome: "denied",
    });
    return toProblemResponse(new BusinessError(UNAUTHENTICATED), { instance: INSTANCE });
  }

  try {
    const result = await resendEmailVerification({ userId: session.userId, ip });
    return jsonNoStore({ data: result });
  } catch (error) {
    if (error instanceof BusinessError) {
      return toProblemResponse(error, { instance: INSTANCE });
    }
    throw error;
  }
}
