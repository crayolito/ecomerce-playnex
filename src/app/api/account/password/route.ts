import { z } from "zod";
import { resolveClientIp } from "../../../../lib/net/client-ip";
import { getPool } from "../../../../lib/db/pool";
import { BusinessError, toProblemResponse } from "../../../../lib/errors/problem";
import { UNAUTHENTICATED, VALIDATION_FAILED } from "../../../../lib/errors/codes";
import { newCorrelationId } from "../../../../lib/errors/correlation";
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
      correlationId: newCorrelationId(),
      userId: null,
      ip,
      outcome: "denied",
    });
    return toProblemResponse(new BusinessError(UNAUTHENTICATED), { instance: INSTANCE });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return toProblemResponse(new BusinessError(VALIDATION_FAILED, "Body inválido"), {
      instance: INSTANCE,
    });
  }
  const parsed = BodySchema.safeParse(body);
  if (!parsed.success) {
    return toProblemResponse(
      new BusinessError(VALIDATION_FAILED, "Datos inválidos", undefined, {
        currentPassword: ["invalid"],
        newPassword: ["invalid"],
      }),
      { instance: INSTANCE },
    );
  }

  const plaintext = await readSessionCookie();
  if (!plaintext) {
    return toProblemResponse(new BusinessError(UNAUTHENTICATED), { instance: INSTANCE });
  }

  try {
    await changePassword({
      userId: session.userId,
      currentPassword: parsed.data.currentPassword,
      newPassword: parsed.data.newPassword,
      keepTokenHash: hashOpaqueToken(plaintext),
      ip,
    });
    return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof BusinessError) {
      return toProblemResponse(error, { instance: INSTANCE });
    }
    throw error;
  }
}
