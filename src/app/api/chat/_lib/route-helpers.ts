import { z } from "zod";
import { CHAT_CONVERSATION_NOT_FOUND, VALIDATION_FAILED } from "../../../../lib/errors/codes";
import { BusinessError } from "../../../../lib/errors/problem";
import { requestProblemResponse } from "../../../../lib/errors/route-response";
import { getSession } from "../../../../lib/session/get-session";
import type { ChatViewer } from "../../../../features/chat/domain/types";

export const CHAT_NO_STORE = { "cache-control": "no-store" } as const;

export function parseChatConversationId(raw: string): string {
  if (!z.uuid().safeParse(raw).success) {
    throw new BusinessError(CHAT_CONVERSATION_NOT_FOUND);
  }
  return raw;
}

export async function resolveChatViewer(req: Request): Promise<ChatViewer> {
  const session = await getSession();
  if (session) {
    return { kind: "user", userId: session.userId, role: session.role };
  }
  const token = req.headers.get("x-chat-token") ?? req.headers.get("x-order-token");
  return token ? { kind: "guest", token } : { kind: "none" };
}

export function chatProblem(
  error: unknown,
  req: Request,
  input: { instance: string; event: string },
): Response {
  return requestProblemResponse({
    error,
    request: req,
    instance: input.instance,
    event: input.event,
    headers: CHAT_NO_STORE,
  });
}

export function chatInvalidBody(
  req: Request,
  input: { instance: string; event: string },
): Response {
  return requestProblemResponse({
    error: new BusinessError(VALIDATION_FAILED),
    request: req,
    instance: input.instance,
    event: input.event,
    headers: CHAT_NO_STORE,
  });
}
