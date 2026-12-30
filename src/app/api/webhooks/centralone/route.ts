import { getPool } from "../../../../lib/db/pool";
import { BusinessError } from "../../../../lib/errors/problem";
import { RATE_LIMITED } from "../../../../lib/errors/codes";
import { internalFailure } from "../../../../lib/errors/internal-failure";
import { checkRateLimit } from "../../../../lib/rate-limit/memory-rate-limit";
import { resolveClientIp } from "../../../../lib/net/client-ip";
import { verifyTimestampedWebhookSignature } from "../../../../features/vemper/domain/provider-webhook-signature";
import { handleProviderWebhook } from "../../../../features/vemper/application/handle-provider-webhook";
import { requestIdsFromRequest } from "../../../../lib/errors/correlation";
import {
  toProblemResponseForRequest,
  withRequestCorrelation,
} from "../../../../lib/errors/route-response";
import { consoleSecuritySink } from "../../../../lib/log/security-event";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const INSTANCE = "/api/webhooks/centralone";
const SIGNATURE_HEADER = "X-CentralOne-Signature";
const TIMESTAMP_HEADER = "X-CentralOne-Timestamp";
const EVENT_ID_HEADER = "X-CentralOne-Event-Id";
const EVENT_HEADER = "X-CentralOne-Event";

/**
 * Webhook de Central One: firma HMAC-SHA256 sobre `${timestamp}.${rawBody}`
 * (ventana de 5 minutos, comparación en tiempo constante). Sin secreto o firma
 * inválida → 401 sin tocar BD. El cuerpo es solo un aviso: se reconcilia por
 * API contra `GET /orders/{id}` y códigos.
 */
export async function POST(req: Request): Promise<Response> {
  const ip = resolveClientIp(req) ?? "unknown";
  const rl = checkRateLimit({
    key: `webhook:centralone:${ip}`,
    limit: 120,
    windowMs: 60_000,
  });
  if (!rl.allowed) {
    consoleSecuritySink({
      event: "rate_limited",
      action: "webhook.centralone",
      userId: null,
      ip,
      at: new Date().toISOString(),
    });
    const err = new BusinessError(RATE_LIMITED);
    return toProblemResponseForRequest({
      error: err,
      request: req,
      instance: INSTANCE,
      event: "webhook_centralone_rate_limited",
    });
  }

  const secret = (process.env.CENTRALONE_WEBHOOK_SECRET ?? "").trim();
  const rawBody = await req.text();
  const signatureHeader = req.headers.get(SIGNATURE_HEADER);
  const timestampHeader = req.headers.get(TIMESTAMP_HEADER);
  const verified =
    secret.length > 0
      ? verifyTimestampedWebhookSignature({
          rawBody,
          secret,
          signatureHeader,
          timestampHeader,
        })
      : { ok: false as const, reason: "secret_missing" };

  if (!verified.ok) {
    consoleSecuritySink({
      event: "webhook_signature_invalid",
      action: "webhook.centralone",
      userId: null,
      ip,
      at: new Date().toISOString(),
    });
    return withRequestCorrelation(
      Response.json({ code: "WEBHOOK_UNAUTHORIZED" }, { status: 401 }),
      req,
    );
  }

  try {
    const pool = getPool();
    const result = await handleProviderWebhook(
      {
        db: pool,
        pool,
        correlationId: requestIdsFromRequest(req).correlationId,
      },
      {
        provider: "centralone",
        rawBody,
        eventIdHeader: req.headers.get(EVENT_ID_HEADER),
        eventHeader: req.headers.get(EVENT_HEADER),
      },
    );
    return withRequestCorrelation(
      Response.json({ data: result }, { status: 200 }),
      req,
    );
  } catch (err) {
    return internalFailure(INSTANCE, "webhook_centralone_failed", err, req);
  }
}
