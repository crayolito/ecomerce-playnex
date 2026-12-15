import { getPool } from "../../../../lib/db/pool";
import { BusinessError } from "../../../../lib/errors/problem";
import { RATE_LIMITED } from "../../../../lib/errors/codes";
import { internalFailure } from "../../../../lib/errors/internal-failure";
import { checkRateLimit } from "../../../../lib/rate-limit/memory-rate-limit";
import { resolveClientIp } from "../../../../lib/net/client-ip";
import {
  verifyWebhookSignature,
  VEMPER_SIGNATURE_HEADER,
} from "../../../../features/vemper/domain/webhook-signature";
import { handleVemperWebhook } from "../../../../features/vemper/application/handle-webhook";
import { requestIdsFromRequest } from "../../../../lib/errors/correlation";
import {
  toProblemResponseForRequest,
  withRequestCorrelation,
} from "../../../../lib/errors/route-response";
import { consoleSecuritySink } from "../../../../lib/log/security-event";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const INSTANCE = "/api/webhooks/vemper";

/**
 * Webhook de Vemper (U6, §7): firma `X-Webhook-Signature: sha256=<hex>` sobre
 * el body crudo (INV-6). Sin secreto configurado o firma inválida → 401; el
 * proveedor reintenta. Rate limit por IP (el webhook no trae sesión).
 */
export async function POST(req: Request): Promise<Response> {
  const ip = resolveClientIp(req) ?? "unknown";
  const rl = checkRateLimit({
    key: `webhook:vemper:${ip}`,
    limit: 120,
    windowMs: 60_000,
  });
  if (!rl.allowed) {
    // Rechazo por abuso: queda auditado sin el body (el webhook no trae sesión,
    // así que la acción se identifica por la ruta y la IP, nunca por el payload).
    consoleSecuritySink({
      event: "rate_limited",
      action: "webhook.vemper",
      userId: null,
      ip,
      at: new Date().toISOString(),
    });
    const err = new BusinessError(RATE_LIMITED);
    return toProblemResponseForRequest({
      error: err,
      request: req,
      instance: INSTANCE,
      event: "webhook_vemper_rate_limited",
    });
  }

  const secret = (process.env.VEMPER_WEBHOOK_SECRET ?? "").trim();
  const rawBody = await req.text();
  const header =
    req.headers.get(VEMPER_SIGNATURE_HEADER) ??
    req.headers.get(VEMPER_SIGNATURE_HEADER.toLowerCase());

  // Sin secreto no hay verificación posible: 401 sin tocar BD (config falta =
  // despliegue incompleto; el proveedor reintenta cuando esté).
  if (!secret || !header || !verifyWebhookSignature({ rawBody, secret, header })) {
    consoleSecuritySink({
      event: "webhook_signature_invalid",
      action: "webhook.vemper",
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
    const result = await handleVemperWebhook(
      { db: getPool(), correlationId: requestIdsFromRequest(req).correlationId },
      { rawBody },
    );
    return withRequestCorrelation(
      Response.json({ data: result }, { status: 200 }),
      req,
    );
  } catch (err) {
    // 500 para que el proveedor reintente; el evento ya quedó registrado en
    // webhook_events (con su error) para el diagnóstico.
    return internalFailure(INSTANCE, "webhook_vemper_failed", err, req);
  }
}
