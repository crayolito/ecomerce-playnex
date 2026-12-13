import { z } from "zod";
import { resolveClientIp } from "../../../../../lib/net/client-ip";
import { BusinessError, toProblemResponse } from "../../../../../lib/errors/problem";
import { UNAUTHENTICATED, VALIDATION_FAILED } from "../../../../../lib/errors/codes";
import { newCorrelationId } from "../../../../../lib/errors/correlation";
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
      }),
      { instance: INSTANCE },
    );
  }

  const plaintext = await readSessionCookie();
  if (!plaintext) {
    return toProblemResponse(new BusinessError(UNAUTHENTICATED), { instance: INSTANCE });
  }

  try {
    await unlinkGoogle({
      userId: session.userId,
      currentPassword: parsed.data.currentPassword,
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
