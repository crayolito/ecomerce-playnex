import { z } from "zod";
import { getPool } from "../../../../lib/db/pool";
import {
  CHAT_ORDER_ACCESS_DENIED,
  INTERNAL_ERROR,
  VALIDATION_FAILED,
} from "../../../../lib/errors/codes";
import { BusinessError, toProblemResponse } from "../../../../lib/errors/problem";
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

function problem(error: unknown, instance: string): Response {
  let response: Response;
  if (error instanceof BusinessError) {
    response = toProblemResponse(error, { instance });
  } else {
    const unavailable = new BusinessError(INTERNAL_ERROR);
    console.error("chat conversations route failed", {
      correlationId: unavailable.correlationId,
      error,
    });
    response = toProblemResponse(unavailable, { instance });
  }
  response.headers.set("cache-control", "no-store");
  return response;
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
    return Response.json({ data }, { status: 200, headers: NO_STORE });
  } catch (error) {
    return problem(error, INSTANCE);
  }
}

export async function POST(req: Request): Promise<Response> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    const invalid = toProblemResponse(new BusinessError(VALIDATION_FAILED), {
      instance: INSTANCE,
    });
    invalid.headers.set("cache-control", "no-store");
    return invalid;
  }

  const parsed = createBodySchema.safeParse(raw);
  if (!parsed.success) {
    const fields: Record<string, string[]> = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path.length > 0 ? issue.path.join(".") : "_";
      (fields[key] ??= []).push(issue.code);
    }
    const invalid = toProblemResponse(new ValidationError(fields), {
      instance: INSTANCE,
    });
    invalid.headers.set("cache-control", "no-store");
    return invalid;  }

  try {
    const session = await sessionViewer();
    const viewer: CreateRequestViewer = session
      ? { kind: "user", userId: session.userId, role: session.role }
      : parsed.data.orderToken
        ? { kind: "guest", orderToken: parsed.data.orderToken }
        : { kind: "none" };

    const data = await createRequest(getPool(), {
      topic: parsed.data.topic,
      note: parsed.data.note,
      orderId: parsed.data.orderId ?? null,
      orderItemId: parsed.data.orderItemId ?? null,
      viewer,
    });
    return Response.json({ data }, { status: 201, headers: NO_STORE });
  } catch (error) {
    return problem(error, INSTANCE);
  }
}
