import { z } from "zod";
import { resolveClientIp } from "../../../../../lib/net/client-ip";
import { BusinessError } from "../../../../../lib/errors/problem";
import { VALIDATION_FAILED } from "../../../../../lib/errors/codes";
import {
  toProblemResponseForRequest,
  withRequestCorrelation,
} from "../../../../../lib/errors/route-response";
import { requestIdsFromRequest } from "../../../../../lib/errors/correlation";
import { completePasswordReset } from "../../../../../features/cuenta/application/password-reset";
import { setSessionCookie } from "../../../../../lib/session/cookie";

export const runtime = "nodejs";

const INSTANCE = "/api/auth/password-reset/complete";

const BodySchema = z.object({
  token: z.string().trim().min(1).max(512),
  newPassword: z.string().min(1).max(512),
});

/**
 * Completar recuperación (AC-R3/R7): el UC hace toda la TX (consume → hash →
 * revoca todo → borde de login → sesión). La cookie se escribe DESPUÉS del
 * commit, solo si la TX terminó bien.
 */
export async function POST(req: Request): Promise<Response> {
  const ip = resolveClientIp(req);
  const fingerprintHeader = req.headers.get("x-device-fingerprint");
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return toProblemResponseForRequest({
      error: new BusinessError(VALIDATION_FAILED, "Body inválido"),
      request: req,
      instance: INSTANCE,
      event: "auth.password_reset.complete.failed",
    });
  }
  const parsed = BodySchema.safeParse(body);
  if (!parsed.success) {
    return toProblemResponseForRequest({
      error: new BusinessError(VALIDATION_FAILED, "Datos inválidos", undefined, {
        token: ["invalid"],
        newPassword: ["invalid"],
      }),
      request: req,
      instance: INSTANCE,
      event: "auth.password_reset.complete.failed",
    });
  }

  try {
    const result = await completePasswordReset(
      {
        token: parsed.data.token,
        newPassword: parsed.data.newPassword,
        ip,
        fingerprintHeader,
        correlationId: requestIdsFromRequest(req).correlationId,
      },
      {},
    );
    await setSessionCookie(result.plaintext);
    return withRequestCorrelation(
      Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } }),
      req,
    );
  } catch (error) {
    return toProblemResponseForRequest({
      error,
      request: req,
      instance: INSTANCE,
      event: "auth.password_reset.complete.failed",
    });
  }
}
