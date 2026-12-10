import { z } from "zod";
import { INTERNAL_ERROR, VALIDATION_FAILED } from "../../../../../../lib/errors/codes";
import { BusinessError, toProblemResponse } from "../../../../../../lib/errors/problem";
import { withTransaction } from "../../../../../../lib/db/with-transaction";
import { getSession } from "../../../../../../lib/session/get-session";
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

function problem(error: unknown): Response {
  let response: Response;
  if (error instanceof BusinessError) {
    response = toProblemResponse(error, { instance: INSTANCE });
  } else {
    const unavailable = new BusinessError(INTERNAL_ERROR);
    console.error("chat refund route failed", {
      correlationId: unavailable.correlationId,
      error,
    });
    response = toProblemResponse(unavailable, { instance: INSTANCE });
  }
  response.headers.set("cache-control", "no-store");
  return response;
}

function invalidBody(): Response {
  const response = toProblemResponse(new BusinessError(VALIDATION_FAILED), {
    instance: INSTANCE,
  });
  response.headers.set("cache-control", "no-store");
  return response;
}

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return invalidBody();
  }

  const parsed = refundBodySchema.safeParse(raw);
  if (!parsed.success) return invalidBody();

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
      }),
    );
    return Response.json({ data }, { status: 200, headers: NO_STORE });
  } catch (error) {
    return problem(error);
  }
}
