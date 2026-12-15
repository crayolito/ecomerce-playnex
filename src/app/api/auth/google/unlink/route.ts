import { z } from "zod";
import { resolveClientIp } from "../../../../../lib/net/client-ip";
import { BusinessError } from "../../../../../lib/errors/problem";
import { UNAUTHENTICATED, VALIDATION_FAILED } from "../../../../../lib/errors/codes";
import { requestIdsFromRequest } from "../../../../../lib/errors/correlation";
import {
  toProblemResponseForRequest,
  withRequestCorrelation,
} from "../../../../../lib/errors/route-response";
import { getSession } from "../../../../../lib/session/get-session";
import { readSessionCookie } from "../../../../../lib/session/cookie";
import { hashOpaqueToken } from "../../../../../lib/tokens/opaque-token";
import { unlinkGoogle } from "../../../../../features/cuenta/application/google-auth";
import { logSecurityEvent } from "../../../../../lib/account/security-log";

export const runtime = "nodejs";

const INSTANCE = "/api/auth/google/unlink";

const BodySchema = z.object({
  currentPassword: z.string().min(1).max(512),
});

/**
 * AC-SES-2: desvincular Google exige sesión, otro método y la contraseña
 * actual. Nunca borra la cuenta ni deja la sesión actual sin método.
 */
export async function POST(req: Request): Promise<Response> {
  const ip = resolveClientIp(req);
  const session = await getSession();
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
      event: "auth.google.unlink.failed",
    });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return toProblemResponseForRequest({
      error: new BusinessError(VALIDATION_FAILED, "Body inválido"),
      request: req,
      instance: INSTANCE,
      event: "auth.google.unlink.failed",
    });
  }
  const parsed = BodySchema.safeParse(body);
  if (!parsed.success) {
    return toProblemResponseForRequest({
      error: new BusinessError(VALIDATION_FAILED, "Datos inválidos", undefined, {
        currentPassword: ["invalid"],
      }),
      request: req,
      instance: INSTANCE,
      event: "auth.google.unlink.failed",
    });
  }

  const plaintext = await readSessionCookie();
  if (!plaintext) {
    return toProblemResponseForRequest({
      error: new BusinessError(UNAUTHENTICATED),
      request: req,
      instance: INSTANCE,
      event: "auth.google.unlink.failed",
    });
  }

  try {
    await unlinkGoogle({
      userId: session.userId,
      currentPassword: parsed.data.currentPassword,
      keepTokenHash: hashOpaqueToken(plaintext),
      ip,
      correlationId: requestIdsFromRequest(req).correlationId,
    });
    return withRequestCorrelation(
      Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } }),
      req,
    );
  } catch (error) {
    if (error instanceof BusinessError) {
      return toProblemResponseForRequest({
        error,
        request: req,
        instance: INSTANCE,
        event: "auth.google.unlink.failed",
      });
    }
    return toProblemResponseForRequest({
      error,
      request: req,
      instance: INSTANCE,
      event: "auth.google.unlink.failed",
    });
  }
}
