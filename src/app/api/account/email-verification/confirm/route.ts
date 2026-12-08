import { resolveClientIp } from "../../../../../lib/net/client-ip";
import { BusinessError, toProblemResponse } from "../../../../../lib/errors/problem";
import { VALIDATION_FAILED } from "../../../../../lib/errors/codes";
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
    return toProblemResponse(new BusinessError(VALIDATION_FAILED, "Body inválido"), {
      instance: INSTANCE,
    });
  }
  if (typeof token !== "string" || token.trim().length === 0 || token.length > 512) {
    return toProblemResponse(
      new BusinessError(VALIDATION_FAILED, "Token requerido", undefined, { token: ["required"] }),
      { instance: INSTANCE },
    );
  }

  try {
    const result = await confirmEmailVerification({ token: token.trim(), ip });
    return Response.json(
      { data: result },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    if (error instanceof BusinessError) {
      return toProblemResponse(error, { instance: INSTANCE });
    }
    throw error;
  }
}
