import { getPool } from "../../../../../../lib/db/pool";
import { UNAUTHENTICATED } from "../../../../../../lib/errors/codes";
import { BusinessError } from "../../../../../../lib/errors/problem";
import {
  requestProblemResponse,
  withRequestCorrelation,
} from "../../../../../../lib/errors/route-response";
import { getSession } from "../../../../../../lib/session/get-session";
import { getItemContent } from "../../../../../../features/entrega/application/get-item-content";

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
  request: Request,
  context: { params: Promise<{ orderItemId: string }> },
): Promise<Response> {
  try {
    const { orderItemId } = await context.params;
    const pool = getPool();
    const session = await getSession({ pool });
    if (session === null) throw new BusinessError(UNAUTHENTICATED);

    const data = await getItemContent(
      {
        orderItemId,
        viewer: { kind: "user", userId: session.userId, role: session.role },
      },
      pool,
    );
    return withRequestCorrelation(
      Response.json({ data }, { status: 200, headers: { "Cache-Control": "no-store" } }),
      request,
    );
  } catch (error) {
    return requestProblemResponse({
      error,
      request,
      instance: INSTANCE,
      event: "account.delivery_content.failed",
      headers: { "Cache-Control": "no-store" },
    });
  }
}
