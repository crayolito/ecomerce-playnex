import "server-only";
import type { PoolClient } from "pg";
import { FORBIDDEN, VALIDATION_FAILED } from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import { digestWebhookBody } from "../../../lib/db/webhook-body";
import { applyBinanceQueryToPayment } from "./binance-apply-query";
import type { BinancePayConfig } from "./binance-config";
import { createBinancePayClient } from "./binance-client";
import { verifyBinanceWebhookSignature } from "./binance-webhook-verify";

export type BinanceWebhookPayload = {
  bizType?: string;
  bizId?: string;
  bizIdStr?: string;
  data?: string | Record<string, unknown>;
};

export type BinanceWebhookRedacted = {
  biz_type: string | null;
  biz_id: string | null;
  data_present: boolean;
};

/**
 * Resumen persistible de un webhook Binance: solo identificadores del evento y
 * la señal de que vino carga útil. `data` queda afuera ENTERO — ahí viajan los
 * datos del pago y nada de eso se necesita para deduplicar ni diagnosticar.
 *
 * Allowlist propia de Pagos (no se importa la de Vemper): cada proveedor
 * define qué de SU evento es seguro guardar.
 */
export function redactBinanceWebhookPayload(
  payload: BinanceWebhookPayload,
): BinanceWebhookRedacted {
  return {
    biz_type: typeof payload.bizType === "string" ? payload.bizType : null,
    // Misma precedencia que el `event_id` del dedup: si `bizIdStr` viene vacío
    // cae a `bizId` (un `??` guardaría "" y rompería la correlación).
    biz_id:
      (typeof payload.bizIdStr === "string" && payload.bizIdStr) ||
      (typeof payload.bizId === "string" && payload.bizId) ||
      null,
    data_present: hasDataContent(payload.data),
  };
}

function hasDataContent(data: BinanceWebhookPayload["data"]): boolean {
  if (typeof data === "string") return data.trim().length > 0;
  if (data && typeof data === "object") return Object.keys(data).length > 0;
  return false;
}

/**
 * Webhook Binance: firma RSA sobre body crudo → idempotencia evento → Query Order → confirm.
 */
export async function handleBinancePayWebhook(
  db: PoolClient,
  input: {
    rawBody: string;
    signatureBase64: string;
    config: BinancePayConfig;
    clock?: { now(): Date };
  },
): Promise<{ handled: boolean; paymentId: string | null }> {
  const ok = verifyBinanceWebhookSignature({
    rawBody: input.rawBody,
    signatureBase64: input.signatureBase64,
    publicKeyPem: input.config.webhookPublicKey,
  });
  if (!ok) throw new BusinessError(FORBIDDEN);

  let parsed: BinanceWebhookPayload;
  try {
    parsed = JSON.parse(input.rawBody) as BinanceWebhookPayload;
  } catch {
    throw new BusinessError(VALIDATION_FAILED);
  }

  const eventId =
    (typeof parsed.bizIdStr === "string" && parsed.bizIdStr) ||
    (typeof parsed.bizId === "string" && parsed.bizId) ||
    null;
  if (!eventId) throw new BusinessError(VALIDATION_FAILED);

  const redacted = redactBinanceWebhookPayload(parsed);
  const digest = digestWebhookBody(input.rawBody);
  const inserted = await db.query<{ id: string }>(
    `INSERT INTO webhook_events (source, event_id, event_type, body_sha256, body_bytes, body_redacted, payment_id)
     VALUES ('binance_pay', $1, $2, $3, $4, $5::jsonb, NULL)
     ON CONFLICT (source, event_id) DO NOTHING
     RETURNING id::text`,
    [
      eventId,
      parsed.bizType ?? null,
      digest.sha256,
      digest.bytes,
      JSON.stringify(redacted),
    ],
  );
  // idempotencia: evento ya visto
  if (!inserted.rows[0]) {
    return { handled: true, paymentId: null };
  }

  let dataObj: Record<string, unknown> = {};
  if (typeof parsed.data === "string") {
    try {
      dataObj = JSON.parse(parsed.data) as Record<string, unknown>;
    } catch {
      dataObj = {};
    }
  } else if (parsed.data && typeof parsed.data === "object") {
    dataObj = parsed.data;
  }

  const merchantTradeNo =
    typeof dataObj.merchantTradeNo === "string"
      ? dataObj.merchantTradeNo
      : null;
  const prepayId =
    typeof dataObj.prepayId === "string" ? dataObj.prepayId : null;

  const paymentRes = await db.query<{
    id: string;
    provider_ref: string | null;
  }>(
    `SELECT id, provider_ref
     FROM payments
     WHERE method_code = 'binance_pay'
       AND (
         ($1::text IS NOT NULL AND provider_ref = $1)
         OR ($2::text IS NOT NULL AND id::text = $2)
       )
     ORDER BY created_at DESC
     LIMIT 1
     FOR UPDATE`,
    [prepayId, merchantTradeNo],
  );
  const payment = paymentRes.rows[0];
  if (!payment) {
    return { handled: false, paymentId: null };
  }

  await db.query(
    `UPDATE webhook_events SET payment_id = $2 WHERE id = $1::bigint`,
    [inserted.rows[0].id, payment.id],
  );

  const client = createBinancePayClient(input.config, undefined, eventId);
  const queryRef = payment.provider_ref ?? prepayId;
  if (!queryRef) return { handled: false, paymentId: payment.id };
  const query = await client.queryOrder(queryRef);

  // `eventId` es estable por entrega y sin PII: sirve de correlación del evento.
  const applied = await applyBinanceQueryToPayment(db, {
    paymentId: payment.id,
    query,
    source: "webhook",
    correlationId: eventId,
    // `raw_confirmation` se persiste en `payments`: va el resumen redactado del
    // webhook, no el evento parseado, para no reintroducir el `data` completo en
    // otra tabla. `query` es la respuesta de Query Order (importes/estado, sin
    // credenciales entregables) y se conserva tal cual.
    rawConfirmation: { webhook: redacted, query },
    clock: input.clock,
  });
  // MISMATCH es una decisión final: el proveedor recibe 2xx y no reintenta.
  // NOT_YET tampoco es error (el poll reintenta); su lectura es `handled:false`.
  return { handled: applied.result !== "NOT_YET", paymentId: payment.id };
}
