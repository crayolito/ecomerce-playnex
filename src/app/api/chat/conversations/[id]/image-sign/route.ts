import { getPool } from "../../../../../../lib/db/pool";
import { withRequestCorrelation } from "../../../../../../lib/errors/route-response";
import { signChatImageUpload } from "../../../../../../features/chat/application/images";
import type { ChatViewer } from "../../../../../../features/chat/domain/types";
import {
  CHAT_NO_STORE,
  chatProblem,
  parseChatConversationId,
  resolveChatViewer,
} from "../../../_lib/route-helpers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const INSTANCE = "/api/chat/conversations/[id]/image-sign";

/**
 * Firma de subida directa a Cloudinary para adjuntos del chat (S6). Autoriza
 * al viewer de la conversación abierta (sesión dueño/admin o tokens invitado/
 * order). Devuelve `{data: {cloudName, apiKey, timestamp, signature, folder,
 * allowedFormats, maxFileSize}}`; nunca el apiSecret.
 */
export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const { id } = await context.params;
    const conversationId = parseChatConversationId(id);
    const viewer: ChatViewer = await resolveChatViewer(req);
    const data = await signChatImageUpload(getPool(), { conversationId, viewer });
    return withRequestCorrelation(
      Response.json(
        { data },
        { status: 200, headers: { ...CHAT_NO_STORE } },
      ),
      req,
    );
  } catch (error) {
    return chatProblem(error, req, { instance: INSTANCE, event: "chat.image_sign.failed" });
  }
}
