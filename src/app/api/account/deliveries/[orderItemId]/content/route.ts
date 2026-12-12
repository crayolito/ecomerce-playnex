import { getPool } from "@/lib/db/pool";
import { UNAUTHENTICATED, INTERNAL_ERROR } from "@/lib/errors/codes";
import { BusinessError, toProblemResponse } from "@/lib/errors/problem";
import { getSession } from "@/lib/session/get-session";
import { getItemContent } from "@/features/entrega/application/get-item-content";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const INSTANCE = "/api/account/deliveries/[orderItemId]/content";

/**
 * `POST /api/account/deliveries/[orderItemId]/content` — reveal del contenido
 * entregado de un ítem (AC-P6/AC-P6b de Cuenta, AC-E19 de Entrega).
 *
 * Cuenta NO descifra ni decide el acceso: delega en `getItemContent` de Entrega,
 * que aplica `canRevealOrderContent` y devuelve filas ya aplanadas. Toda negativa
 * llega como 404 (`RESOURCE_NOT_FOUND`) sin filtrar si el ítem existe.
 */
export async function POST(
  _request: Request,
  context: { params: Promise<{ orderItemId: string }> },
): Promise<Response> {
  const { orderItemId } = await context.params;
  const pool = getPool();

  const session = await getSession({ pool });
  if (session === null) {
    return noStore(
      toProblemResponse(new BusinessError(UNAUTHENTICATED), { instance: INSTANCE }),
    );
  }

  try {
    const data = await getItemContent(
      {
        orderItemId,
        viewer: { kind: "user", userId: session.userId, role: session.role },
      },
      pool,
    );
    return noStore(
      Response.json({ data }, { status: 200, headers: { "Cache-Control": "no-store" } }),
    );
  } catch (error) {
    if (error instanceof BusinessError) {
      return noStore(toProblemResponse(error, { instance: INSTANCE }));
    }
    const unavailable = new BusinessError(INTERNAL_ERROR);
    console.error("delivery content reveal failed", {
      correlationId: unavailable.correlationId,
      error,
    });
    return noStore(toProblemResponse(unavailable, { instance: INSTANCE }));
  }
}

/** El contenido entregado nunca se cachea (ni en el navegador ni en un proxy). */
function noStore(response: Response): Response {
  response.headers.set("Cache-Control", "no-store");
  return response;
}
