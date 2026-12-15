import { checkRateLimit } from "../../../../lib/rate-limit/memory-rate-limit";
import { resolveClientIp } from "../../../../lib/net/client-ip";
import { getPool } from "../../../../lib/db/pool";
import { BusinessError, toProblemResponse } from "../../../../lib/errors/problem";
import { internalFailure } from "../../../../lib/errors/internal-failure";
import { RATE_LIMITED } from "../../../../lib/errors/codes";
import { getCachedPaymentCredentials } from "../../../../features/payments/application/payment-credentials-cache";
import { handleBinancePayWebhook } from "../../../../features/payments/lib/binance-webhook";

export const runtime = "nodejs";

const INSTANCE = "/api/webhooks/binance-pay";

export async function POST(req: Request): Promise<Response> {
  // Fuente única: cuenta hops confiables desde la derecha. El extremo
  // izquierdo de x-forwarded-for lo controla el cliente (rate limit evadible).
  const ip = resolveClientIp(req) ?? "unknown";
  const rl = checkRateLimit({
    key: `webhook:binance:${ip}`,
    limit: 120,
    windowMs: 60_000,
  });
  if (!rl.allowed) {
    const err = new BusinessError(RATE_LIMITED);
    (err as BusinessError & { retryAfterSec: number }).retryAfterSec =
      rl.retryAfterSec;
    return toProblemResponse(err, { instance: INSTANCE });
  }

  const pool = getPool();
  const resolved = await getCachedPaymentCredentials("binance_pay", {
    db: pool,
    env: process.env,
  });
  const config = resolved.values;
  if (!config || resolved.source === "unavailable") {
    // Config faltante = despliegue roto, no un problema de permisos del cliente.
    return internalFailure(
      INSTANCE,
      "webhook_binance_config_missing",
      new Error("BinancePay config missing"),
    );
  }

  const signature =
    req.headers.get("BinancePay-Signature") ??
    req.headers.get("binancepay-signature") ??
    "";
  const rawBody = await req.text();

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
      return toProblemResponse(err, { instance: INSTANCE });
    }
    // Falla inesperada: 500 para que el proveedor reintente (la TX ya volvió
    // atrás) y log con correlationId para atar el incidente.
    return internalFailure(INSTANCE, "webhook_binance_failed", err);
  } finally {
    client.release();
  }
}
