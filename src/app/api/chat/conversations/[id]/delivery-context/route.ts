import { getPool } from "../../../../../../lib/db/pool";
import { withRequestCorrelation } from "../../../../../../lib/errors/route-response";
import { getManualDeliveryContext } from "../../../../../../features/chat/application/manual-delivery";
import type { ChatViewer } from "../../../../../../features/chat/domain/types";
import {
  CHAT_NO_STORE,
  chatProblem,
  parseChatConversationId,
  resolveChatViewer,
} from "../../../_lib/route-helpers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const INSTANCE = "/api/chat/conversations/[id]/delivery-context";

/**
 * S7 (d): contexto admin para el modal de entrega del hilo `manual_request`:
 * `{data: {conversationId, orderId, items: [{orderItemId, productTitle,
 * variantName, manualFulfillmentType, quantity, hasDraft, draft, canComplete}]}}`.
 * Nunca expone contenido de entrega a roles no admin.
 */
export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const { id } = await context.params;
    const conversationId = parseChatConversationId(id);
    const viewer: ChatViewer = await resolveChatViewer(req);
    const data = await getManualDeliveryContext(getPool(), { conversationId, viewer });
    return withRequestCorrelation(
      Response.json({ data }, { status: 200, headers: { ...CHAT_NO_STORE } }),
      req,
    );
  } catch (error) {
    return chatProblem(error, req, {
      instance: INSTANCE,
      event: "chat.delivery_context.failed",
    });
  }
}
