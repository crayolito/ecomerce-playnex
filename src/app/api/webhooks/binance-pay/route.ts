import { checkRateLimit } from "../../../../lib/rate-limit/memory-rate-limit";
import { getPool } from "../../../../lib/db/pool";
import { BusinessError, toProblemResponse } from "../../../../lib/errors/problem";
import { FORBIDDEN, RATE_LIMITED } from "../../../../lib/errors/codes";
import { loadBinancePayConfig } from "../../../../features/payments/lib/binance-config";
import { handleBinancePayWebhook } from "../../../../features/payments/lib/binance-webhook";

export const runtime = "nodejs";

export async function POST(req: Request): Promise<Response> {
  const ip =
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  const rl = checkRateLimit({
    key: `webhook:binance:${ip}`,
    limit: 120,
    windowMs: 60_000,
  });
  if (!rl.allowed) {
    const err = new BusinessError(RATE_LIMITED);
    (err as BusinessError & { retryAfterSec: number }).retryAfterSec =
      rl.retryAfterSec;
    return toProblemResponse(err, { instance: "/api/webhooks/binance-pay" });
  }

  const config = loadBinancePayConfig();
  if (!config) {
    return toProblemResponse(new BusinessError(FORBIDDEN), {
      instance: "/api/webhooks/binance-pay",
    });
  }

  const signature =
    req.headers.get("BinancePay-Signature") ??
    req.headers.get("binancepay-signature") ??
    "";
  const rawBody = await req.text();

  const pool = getPool();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await handleBinancePayWebhook(client, {
      rawBody,
      signatureBase64: signature,
      config,
    });
    await client.query("COMMIT");
    return Response.json({ data: result });
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch {
      /* */
    }
    if (err instanceof BusinessError) {
      return toProblemResponse(err, { instance: "/api/webhooks/binance-pay" });
    }
    return toProblemResponse(new BusinessError(FORBIDDEN), {
      instance: "/api/webhooks/binance-pay",
    });
  } finally {
    client.release();
  }
}
