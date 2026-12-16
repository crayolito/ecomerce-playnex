import { z } from "zod";
import { VALIDATION_FAILED } from "../../../../../../lib/errors/codes";
import { BusinessError } from "../../../../../../lib/errors/problem";
import {
  requestProblemResponse,
  withRequestCorrelation,
} from "../../../../../../lib/errors/route-response";
import { withTransaction } from "../../../../../../lib/db/with-transaction";
import { getSession } from "../../../../../../lib/session/get-session";
import { requestIdsFromRequest } from "../../../../../../lib/errors/correlation";
import { requestRefund } from "../../../../../../features/chat/application/request-refund";
import { createPaymentRefundPort } from "../../../../../../features/chat/infra/payment-refund-adapter";
import type { ChatViewer } from "../../../../../../features/chat/domain/types";
import { createAntifraudOrderReleasePort } from "../../../../../../features/antifraud/adapters/order-release-port";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const INSTANCE = "/api/chat/conversations/[id]/refund-requests";
const NO_STORE = { "cache-control": "no-store" } as const;

const refundBodySchema = z.object({
  orderItemId: z.string().uuid(),
  note: z.string().nullish(),
  guestWhatsapp: z.string().nullish(),
});

function problem(error: unknown, request: Request): Response {
  return requestProblemResponse({
    error,
    request,
    instance: INSTANCE,
    event: "chat.refund.failed",
    headers: { "cache-control": "no-store" },
  });
}

function invalidBody(request: Request): Response {
  return requestProblemResponse({
    error: new BusinessError(VALIDATION_FAILED),
    request,
    instance: INSTANCE,
    event: "chat.refund.failed",
    headers: { "cache-control": "no-store" },
  });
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

  const parsed = refundBodySchema.safeParse(raw);
  if (!parsed.success) return invalidBody(req);

  try {
    const { id } = await context.params;
    const session = await getSession();
    const chatToken = req.headers.get("x-chat-token");
    const viewer: ChatViewer = session
      ? { kind: "user", userId: session.userId, role: session.role }
      : chatToken
        ? { kind: "guest", token: chatToken }
        : { kind: "none" };

    const data = await withTransaction((client) =>
      requestRefund(client, {
        conversationId: id,
        orderItemId: parsed.data.orderItemId,
        note: parsed.data.note,
        guestWhatsapp: parsed.data.guestWhatsapp,
        viewer,
        port: createPaymentRefundPort(client, createAntifraudOrderReleasePort()),
        correlationId: requestIdsFromRequest(req).correlationId,
      }),
    );
    return withRequestCorrelation(
      Response.json({ data }, { status: 200, headers: NO_STORE }),
      req,
    );
  } catch (error) {
    return problem(error, req);
  }
}
