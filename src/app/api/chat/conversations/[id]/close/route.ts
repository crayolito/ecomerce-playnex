import { getPool } from "../../../../../../lib/db/pool";
import { INTERNAL_ERROR } from "../../../../../../lib/errors/codes";
import { BusinessError, toProblemResponse } from "../../../../../../lib/errors/problem";
import { getSession } from "../../../../../../lib/session/get-session";
import { closeRequest } from "../../../../../../features/chat/application/close-request";
import type { ChatViewer } from "../../../../../../features/chat/domain/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const INSTANCE = "/api/chat/conversations/[id]/close";
const NO_STORE = { "cache-control": "no-store" } as const;

function problem(error: unknown): Response {
  let response: Response;
  if (error instanceof BusinessError) {
    response = toProblemResponse(error, { instance: INSTANCE });
  } else {
    const unavailable = new BusinessError(INTERNAL_ERROR);
    console.error("chat close route failed", {
      correlationId: unavailable.correlationId,
      error,
    });
    response = toProblemResponse(unavailable, { instance: INSTANCE });
  }
  response.headers.set("cache-control", "no-store");
  return response;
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

    const data = await closeRequest(getPool(), { conversationId: id, viewer });
    return Response.json({ data }, { status: 200, headers: NO_STORE });
  } catch (error) {
    return problem(error);
  }
}
