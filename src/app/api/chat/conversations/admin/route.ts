import { z } from "zod";
import { withTransaction } from "../../../../../lib/db/with-transaction";
import { VALIDATION_FAILED } from "../../../../../lib/errors/codes";
import { BusinessError } from "../../../../../lib/errors/problem";
import {
  requestProblemResponse,
  withRequestCorrelation,
} from "../../../../../lib/errors/route-response";
import { requestIdsFromRequest } from "../../../../../lib/errors/correlation";
import { getSession } from "../../../../../lib/session/get-session";
import { startAdminConversation } from "../../../../../features/chat/application/messages";
import type { ChatViewer } from "../../../../../features/chat/domain/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const INSTANCE = "/api/chat/conversations/admin";
const NO_STORE = { "cache-control": "no-store" } as const;

const startBodySchema = z.strictObject({
  orderId: z.uuid(),
  message: z.string(),
});

function problem(error: unknown, request: Request): Response {
  return requestProblemResponse({
    error,
    request,
    instance: INSTANCE,
    event: "chat.admin_start.failed",
    headers: { "cache-control": "no-store" },
  });
}

export async function POST(req: Request): Promise<Response> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return problem(new BusinessError(VALIDATION_FAILED), req);
  }
  const parsed = startBodySchema.safeParse(raw);
  if (!parsed.success) return problem(new BusinessError(VALIDATION_FAILED), req);

  try {
    const session = await getSession();
    const viewer: ChatViewer = session
      ? { kind: "user", userId: session.userId, role: session.role }
      : { kind: "none" };
    const data = await withTransaction((client) =>
      startAdminConversation(client, {
        viewer,
        orderId: parsed.data.orderId,
        message: parsed.data.message,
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
