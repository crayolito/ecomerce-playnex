import { getPool } from "../../../../../../lib/db/pool";
import {
  requestProblemResponse,
  withRequestCorrelation,
} from "../../../../../../lib/errors/route-response";
import { getSession } from "../../../../../../lib/session/get-session";
import { requestIdsFromRequest } from "../../../../../../lib/errors/correlation";
import { closeRequest } from "../../../../../../features/chat/application/close-request";
import type { ChatViewer } from "../../../../../../features/chat/domain/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const INSTANCE = "/api/chat/conversations/[id]/close";
const NO_STORE = { "cache-control": "no-store" } as const;

function problem(error: unknown, request: Request): Response {
  return requestProblemResponse({
    error,
    request,
    instance: INSTANCE,
    event: "chat.close.failed",
    headers: { "cache-control": "no-store" },
  });
}

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const { id } = await context.params;
    const session = await getSession();
    const chatToken = req.headers.get("x-chat-token");
    const viewer: ChatViewer = session
      ? { kind: "user", userId: session.userId, role: session.role }
      : chatToken
        ? { kind: "guest", token: chatToken }
        : { kind: "none" };

    const data = await closeRequest(getPool(), {
      conversationId: id,
      viewer,
      correlationId: requestIdsFromRequest(req).correlationId,
    });
    return withRequestCorrelation(
      Response.json({ data }, { status: 200, headers: NO_STORE }),
      req,
    );
  } catch (error) {
    return problem(error, req);
  }
}
