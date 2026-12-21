import { z } from "zod";
import { getPool } from "../../../../../../lib/db/pool";
import { withTransaction } from "../../../../../../lib/db/with-transaction";
import { withRequestCorrelation } from "../../../../../../lib/errors/route-response";
import { requestIdsFromRequest } from "../../../../../../lib/errors/correlation";
import { resolveClientIp } from "../../../../../../lib/net/client-ip";
import { completeManualDeliveryFromChat } from "../../../../../../features/chat/application/manual-delivery";
import type { ChatViewer } from "../../../../../../features/chat/domain/types";
import {
  CHAT_NO_STORE,
  chatInvalidBody,
  chatProblem,
  parseChatConversationId,
  resolveChatViewer,
} from "../../../_lib/route-helpers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const INSTANCE = "/api/chat/conversations/[id]/delivery-complete";

const completeBodySchema = z.strictObject({
  orderItemId: z.string().uuid(),
});

/**
 * S7 (b): completa la entrega del ítem usando el borrador `delivery` guardado
 * en el servidor. Admin-only. Body `{orderItemId}`. Devuelve
 * `{data: {orderId, itemId, deliveryId, conversationClosed}}` (200).
 */
export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return chatInvalidBody(req, {
      instance: INSTANCE,
      event: "chat.delivery_complete.failed",
    });
  }
  const parsed = completeBodySchema.safeParse(raw);
  if (!parsed.success) {
    return chatInvalidBody(req, {
      instance: INSTANCE,
      event: "chat.delivery_complete.failed",
    });
  }
  try {
    const { id } = await context.params;
    const conversationId = parseChatConversationId(id);
    const viewer: ChatViewer = await resolveChatViewer(req);
    const correlationId = requestIdsFromRequest(req).correlationId;
    const ip = resolveClientIp(req);
    const data = await withTransaction((client) =>
      completeManualDeliveryFromChat(client, {
        conversationId,
        viewer,
        orderItemId: parsed.data.orderItemId,
        ip,
        correlationId,
      }),
    );
    return withRequestCorrelation(
      Response.json({ data }, { status: 200, headers: { ...CHAT_NO_STORE } }),
      req,
    );
  } catch (error) {
    return chatProblem(error, req, {
      instance: INSTANCE,
      event: "chat.delivery_complete.failed",
    });
  }
}
