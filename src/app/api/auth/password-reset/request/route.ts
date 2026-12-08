import { z } from "zod";
import { resolveClientIp } from "../../../../../lib/net/client-ip";
import { BusinessError, toProblemResponse } from "../../../../../lib/errors/problem";
import { VALIDATION_FAILED } from "../../../../../lib/errors/codes";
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
    return toProblemResponse(new BusinessError(VALIDATION_FAILED, "Body inválido"), {
      instance: INSTANCE,
    });
  }
  const parsed = BodySchema.safeParse(body);
  if (!parsed.success) {
    return toProblemResponse(
      new BusinessError(VALIDATION_FAILED, "Datos inválidos", undefined, {
        email: ["invalid"],
        turnstileToken: ["invalid"],
      }),
      { instance: INSTANCE },
    );
  }

  try {
    await requestPasswordReset({ ...parsed.data, ip });
    return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof BusinessError) {
      return toProblemResponse(error, { instance: INSTANCE });
    }
    throw error;
  }
}
