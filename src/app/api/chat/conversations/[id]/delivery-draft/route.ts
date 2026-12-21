import { z } from "zod";
import { getPool } from "../../../../../../lib/db/pool";
import { withTransaction } from "../../../../../../lib/db/with-transaction";
import { withRequestCorrelation } from "../../../../../../lib/errors/route-response";
import { requestIdsFromRequest } from "../../../../../../lib/errors/correlation";
import { sendManualDeliveryDraft } from "../../../../../../features/chat/application/manual-delivery";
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

const INSTANCE = "/api/chat/conversations/[id]/delivery-draft";

const accountSchema = z.strictObject({
  email: z.string(),
  password: z.string(),
  profile: z.string().optional(),
  cutoffDate: z.string().optional(),
});

const draftBodySchema = z.strictObject({
  orderItemId: z.string().uuid(),
  codes: z.array(z.string()).max(100).optional(),
  accounts: z.array(accountSchema).max(100).optional(),
});

/**
 * S7 (a): crea o edita el mensaje `delivery` del ítem en el hilo manual del
 * pedido. Admin-only. Body `{orderItemId, codes}` (code_pool) o
 * `{orderItemId, accounts}` (account_pool); cantidad exacta = quantity del
 * ítem. Devuelve `{data: ChatMessageDTO}` (200).
 */
export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return chatInvalidBody(req, { instance: INSTANCE, event: "chat.delivery_draft.failed" });
  }
  const parsed = draftBodySchema.safeParse(raw);
  if (!parsed.success) {
    return chatInvalidBody(req, { instance: INSTANCE, event: "chat.delivery_draft.failed" });
  }
  try {
    const { id } = await context.params;
    const conversationId = parseChatConversationId(id);
    const viewer: ChatViewer = await resolveChatViewer(req);
    const data = await withTransaction((client) =>
      sendManualDeliveryDraft(client, {
        conversationId,
        viewer,
        orderItemId: parsed.data.orderItemId,
        ...(parsed.data.codes !== undefined ? { codes: parsed.data.codes } : {}),
        ...(parsed.data.accounts !== undefined ? { accounts: parsed.data.accounts } : {}),
        correlationId: requestIdsFromRequest(req).correlationId,
      }),
    );
    return withRequestCorrelation(
      Response.json({ data }, { status: 200, headers: { ...CHAT_NO_STORE } }),
      req,
    );
  } catch (error) {
    return chatProblem(error, req, { instance: INSTANCE, event: "chat.delivery_draft.failed" });
  }
}
