import { z } from "zod";
import { getPool } from "../../../../../../lib/db/pool";
import { withTransaction } from "../../../../../../lib/db/with-transaction";
import {
  CHAT_CONVERSATION_NOT_FOUND,
  VALIDATION_FAILED,
} from "../../../../../../lib/errors/codes";
import { BusinessError } from "../../../../../../lib/errors/problem";
import {
  requestProblemResponse,
  withRequestCorrelation,
} from "../../../../../../lib/errors/route-response";
import { requestIdsFromRequest } from "../../../../../../lib/errors/correlation";
import { getSession } from "../../../../../../lib/session/get-session";
import {
  listMessagesForConversation,
  sendMessage,
} from "../../../../../../features/chat/application/messages";
import type { ChatViewer } from "../../../../../../features/chat/domain/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const INSTANCE = "/api/chat/conversations/[id]/messages";
const NO_STORE = { "cache-control": "no-store" } as const;

const imageAttachmentSchema = z.strictObject({
  publicId: z.string().min(1).max(200),
  version: z.number().int().positive(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  format: z.string().min(1).max(10),
  bytes: z.number().int().positive(),
});

const sendBodySchema = z.strictObject({
  body: z.string().max(4000).optional(),
  image: imageAttachmentSchema.optional(),
});

function problem(error: unknown, request: Request): Response {
  return requestProblemResponse({
    error,
    request,
    instance: INSTANCE,
    event: "chat.messages.failed",
    headers: { "cache-control": "no-store" },
  });
}

function invalidBody(request: Request): Response {
  return requestProblemResponse({
    error: new BusinessError(VALIDATION_FAILED),
    request,
    instance: INSTANCE,
    event: "chat.messages.failed",
    headers: { "cache-control": "no-store" },
  });
}

function parseConversationId(raw: string): string {
  if (!z.uuid().safeParse(raw).success) {
    throw new BusinessError(CHAT_CONVERSATION_NOT_FOUND);
  }
  return raw;
}

async function resolveViewer(req: Request): Promise<ChatViewer> {
  const session = await getSession();
  if (session) {
    return { kind: "user", userId: session.userId, role: session.role };
  }
  const token =
    req.headers.get("x-chat-token") ?? req.headers.get("x-order-token");
  return token ? { kind: "guest", token } : { kind: "none" };
}

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const { id } = await context.params;
    const conversationId = parseConversationId(id);
    const url = new URL(req.url);
    const rawLimit = Number(url.searchParams.get("limit") ?? "30");
    const data = await listMessagesForConversation(getPool(), {
      conversationId,
      viewer: await resolveViewer(req),
      limit: Number.isFinite(rawLimit) ? rawLimit : 30,
      before: url.searchParams.get("before"),
      after: url.searchParams.get("after"),
    });
    return withRequestCorrelation(
      Response.json({ data }, { status: 200, headers: NO_STORE }),
      req,
    );
  } catch (error) {
    return problem(error, req);
  }
}

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return invalidBody(req);
  }
  const parsed = sendBodySchema.safeParse(raw);
  if (!parsed.success) return invalidBody(req);

  try {
    const { id } = await context.params;
    const conversationId = parseConversationId(id);
    const viewer = await resolveViewer(req);
    const data = await withTransaction((client) =>
      sendMessage(client, {
        conversationId,
        viewer,
        ...(parsed.data.body !== undefined ? { body: parsed.data.body } : {}),
        ...(parsed.data.image !== undefined ? { image: parsed.data.image } : {}),
        correlationId: requestIdsFromRequest(req).correlationId,
      }),
    );
    return withRequestCorrelation(
      Response.json({ data }, { status: 201, headers: NO_STORE }),
      req,
    );
  } catch (error) {
    return problem(error, req);
  }
}
