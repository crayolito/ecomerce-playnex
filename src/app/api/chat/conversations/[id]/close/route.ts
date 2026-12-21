import { getPool } from "../../../../../../lib/db/pool";
import {
  requestProblemResponse,
  withRequestCorrelation,
} from "../../../../../../lib/errors/route-response";
import { requestIdsFromRequest } from "../../../../../../lib/errors/correlation";
import { closeRequest } from "../../../../../../features/chat/application/close-request";
import type { ChatViewer } from "../../../../../../features/chat/domain/types";
import {
  CHAT_NO_STORE,
  parseChatConversationId,
  resolveChatViewer,
} from "../../../_lib/route-helpers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const INSTANCE = "/api/chat/conversations/[id]/close";

function problem(error: unknown, request: Request): Response {
  return requestProblemResponse({
    error,
    request,
    instance: INSTANCE,
    event: "chat.close.failed",
    headers: CHAT_NO_STORE,
  });
}

/**
 * Cierre manual según tema (S5): `general` cliente dueño/admin; `order_issue`
 * sólo admin; `manual_request` nadie (se cierra automáticamente al completar
 * la entrega). Acepta sesión o tokens de invitado (`x-chat-token` o
 * `x-order-token`), con autorización por objeto y rate limit.
 */
export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const { id } = await context.params;
    const conversationId = parseChatConversationId(id);
    const viewer: ChatViewer = await resolveChatViewer(req);
    const data = await closeRequest(getPool(), {
      conversationId,
      viewer,
      correlationId: requestIdsFromRequest(req).correlationId,
    });
    return withRequestCorrelation(
      Response.json({ data }, { status: 200, headers: { ...CHAT_NO_STORE } }),
      req,
    );
  } catch (error) {
    return problem(error, req);
  }
}
