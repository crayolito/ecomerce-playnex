import { z } from "zod";
import { getPool } from "../../../../lib/db/pool";
import { withTransaction } from "../../../../lib/db/with-transaction";
import {
  CHAT_ORDER_ACCESS_DENIED,
  VALIDATION_FAILED,
} from "../../../../lib/errors/codes";
import { BusinessError } from "../../../../lib/errors/problem";
import {
  requestProblemResponse,
  withRequestCorrelation,
} from "../../../../lib/errors/route-response";
import { getSession } from "../../../../lib/session/get-session";
import { createRequest, type CreateRequestViewer } from "../../../../features/chat/application/create-request";
import { listRequests } from "../../../../features/chat/application/list-requests";
import { CHAT_TOPICS } from "../../../../features/chat/domain/topic-policy";
import type { ChatViewer } from "../../../../features/chat/domain/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const INSTANCE = "/api/chat/conversations";
const NO_STORE = { "cache-control": "no-store" } as const;

const createBodySchema = z.object({
  topic: z.enum(CHAT_TOPICS as [string, ...string[]]),
  note: z.string().nullish(),
  orderId: z.string().uuid().nullish(),
  orderItemId: z.string().uuid().nullish(),
  orderToken: z.string().min(1).max(200).nullish(),
});

async function sessionViewer(): Promise<Extract<ChatViewer, { kind: "user" }> | null> {
  const session = await getSession();
  if (!session) return null;
  return { kind: "user", userId: session.userId, role: session.role };
}

class ValidationError extends BusinessError {
  readonly fields: Record<string, string[]>;
  constructor(fields: Record<string, string[]>) {
    super(VALIDATION_FAILED);
    this.fields = fields;
  }
}

function problem(error: unknown, request: Request, instance: string): Response {
  return requestProblemResponse({
    error,
    request,
    instance,
    event: "chat.conversations.failed",
    headers: { "cache-control": "no-store" },
  });
}

export async function GET(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const limit = Number(url.searchParams.get("limit") ?? "20");
  const offset = Number(url.searchParams.get("offset") ?? "0");

  try {
    const viewer =
      (await sessionViewer()) ??
      (req.headers.get("x-order-token")
        ? ({ kind: "guest", token: req.headers.get("x-order-token") } as ChatViewer)
        : null);
    if (!viewer) throw new BusinessError(CHAT_ORDER_ACCESS_DENIED);

    const data = await listRequests(getPool(), {
      viewer,
      limit: Number.isFinite(limit) ? limit : 20,
      offset: Number.isFinite(offset) ? offset : 0,
    });
    return withRequestCorrelation(
      Response.json({ data }, { status: 200, headers: NO_STORE }),
      req,
    );
  } catch (error) {
    return problem(error, req, INSTANCE);
  }
}

export async function POST(req: Request): Promise<Response> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return problem(new BusinessError(VALIDATION_FAILED), req, INSTANCE);
  }

  const parsed = createBodySchema.safeParse(raw);
  if (!parsed.success) {
    const fields: Record<string, string[]> = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path.length > 0 ? issue.path.join(".") : "_";
      (fields[key] ??= []).push(issue.code);
    }
    return problem(new ValidationError(fields), req, INSTANCE);
  }

  try {
    const session = await sessionViewer();
    const viewer: CreateRequestViewer = session
      ? { kind: "user", userId: session.userId, role: session.role }
      : parsed.data.orderToken
        ? { kind: "guest", orderToken: parsed.data.orderToken }
        : { kind: "none" };

    const data = await withTransaction((client) =>
      createRequest(client, {
        topic: parsed.data.topic,
        note: parsed.data.note,
        orderId: parsed.data.orderId ?? null,
        orderItemId: parsed.data.orderItemId ?? null,
        viewer,
      }),
    );
    return withRequestCorrelation(
      Response.json({ data }, { status: 201, headers: NO_STORE }),
      req,
    );
  } catch (error) {
    return problem(error, req, INSTANCE);
  }
}
