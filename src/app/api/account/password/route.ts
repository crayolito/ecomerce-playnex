import { z } from "zod";
import { resolveClientIp } from "../../../../lib/net/client-ip";
import { getPool } from "../../../../lib/db/pool";
import { BusinessError } from "../../../../lib/errors/problem";
import { UNAUTHENTICATED, VALIDATION_FAILED } from "../../../../lib/errors/codes";
import { requestIdsFromRequest } from "../../../../lib/errors/correlation";
import {
  toProblemResponseForRequest,
  withRequestCorrelation,
} from "../../../../lib/errors/route-response";
import { getSession } from "../../../../lib/session/get-session";
import { readSessionCookie } from "../../../../lib/session/cookie";
import { hashOpaqueToken } from "../../../../lib/tokens/opaque-token";
import { changePassword } from "../../../../features/cuenta/application/change-password";
import { logSecurityEvent } from "../../../../lib/account/security-log";

export const runtime = "nodejs";

const INSTANCE = "/api/account/password";

const BodySchema = z.object({
  currentPassword: z.string().min(1).max(512),
  newPassword: z.string().min(1).max(512),
});

/**
 * Cambio de contraseña (AC-P9, D6): exige la actual y revoca todas las sesiones
 * MENOS la que ejecuta el cambio (hash de la cookie actual).
 */
export async function POST(req: Request): Promise<Response> {
  const ip = resolveClientIp(req);
  const pool = getPool();
  const session = await getSession({ pool });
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
      event: "account.password.failed",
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
      event: "account.password.failed",
    });
  }
  const parsed = BodySchema.safeParse(body);
  if (!parsed.success) {
    return toProblemResponseForRequest({
      error: new BusinessError(VALIDATION_FAILED, "Datos inválidos", undefined, {
        currentPassword: ["invalid"],
        newPassword: ["invalid"],
      }),
      request: req,
      instance: INSTANCE,
      event: "account.password.failed",
    });
  }

  const plaintext = await readSessionCookie();
  if (!plaintext) {
    return toProblemResponseForRequest({
      error: new BusinessError(UNAUTHENTICATED),
      request: req,
      instance: INSTANCE,
      event: "account.password.failed",
    });
  }

  try {
    await changePassword({
      userId: session.userId,
      currentPassword: parsed.data.currentPassword,
      newPassword: parsed.data.newPassword,
      keepTokenHash: hashOpaqueToken(plaintext),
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
      event: "account.password.failed",
    });
  }
}
