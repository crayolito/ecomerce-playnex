import { headers } from "next/headers";
import { getPool } from "../../../../../../lib/db/pool";
import { BusinessError } from "../../../../../../lib/errors/problem";
import { requestIdsFromRequest } from "../../../../../../lib/errors/correlation";
import {
  toProblemResponseForRequest,
  withRequestCorrelation,
} from "../../../../../../lib/errors/route-response";
import { getSessionContext } from "../../../../../../lib/session/get-session";
import { servePaymentQrPreview } from "../../../../../../features/admin/application/serve-payment-qr-preview";

export const runtime = "nodejs";
const INSTANCE = "/api/admin/payment-config/qr/preview";

function withPreviewHeaders(response: Response): Response {
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("X-Robots-Tag", "noindex");
  return response;
}

export async function GET(request: Request): Promise<Response> {
  try {
    const url = new URL(request.url);
    const versionParam = url.searchParams.get("version");
    const correlationId = requestIdsFromRequest(request).correlationId;
    const result = await servePaymentQrPreview(
      {
        methodCode: url.searchParams.get("methodCode") ?? "",
        ...(versionParam !== null ? { version: versionParam } : {}),
      },
      {
        getSessionContext,
        getIp: async () => (await headers()).get("x-forwarded-for"),
        db: getPool(),
        env: process.env,
      },
    );
    if (!result.ok) {
      return withPreviewHeaders(
        toProblemResponseForRequest({
          error: new BusinessError(result.error.code, undefined, correlationId),
          request,
          instance: INSTANCE,
          event: "admin.payment_config.qr_preview.failed",
          headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" },
        }),
      );
    }
    return withPreviewHeaders(
      withRequestCorrelation(
        new Response(null, {
          status: 302,
          headers: {
            Location: result.data.url,
            "Cache-Control": "no-store",
            "X-Robots-Tag": "noindex",
          },
        }),
        request,
      ),
    );
  } catch (error) {
    return withPreviewHeaders(
      toProblemResponseForRequest({
        error,
        request,
        instance: INSTANCE,
        event: "admin.payment_config.qr_preview.failed",
        headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" },
      }),
    );
  }
}
