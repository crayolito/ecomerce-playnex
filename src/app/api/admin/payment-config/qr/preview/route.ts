import { headers } from "next/headers";
import { getPool } from "../../../../../../lib/db/pool";
import { BusinessError, toProblemResponse } from "../../../../../../lib/errors/problem";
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
  const url = new URL(request.url);
  const versionParam = url.searchParams.get("version");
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
      toProblemResponse(
        new BusinessError(
          result.error.code,
          undefined,
          result.error.correlationId,
        ),
        { instance: INSTANCE },
      ),
    );
  }
  return new Response(null, {
    status: 302,
    headers: {
      Location: result.data.url,
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}
