/**
 * Procesamiento del webhook de Vemper (U6): registra el evento y resuelve el
 * intent de la orden referenciada. Idempotente por construcción:
 * - `webhook_events` rechaza `<source>:<order_id>:<status>` repetido
 *   (UNIQUE(source,event_id), sin id de evento en Vemper — §7);
 * - `completeProviderDelivery` es idempotente (única entrega por ítem).
 * Puro respecto de HTTP: recibe el body crudo ya leído y el pool inyectado.
 */
import type { Pool, PoolClient } from "pg";

import { normalizeVemperOrder } from "../domain/vemper-shape";
import { vemperDeliveryContent } from "../domain/vemper-fulfillment";
import {
  redactVemperWebhookPayload,
  type RedactedWebhookBody,
} from "../domain/webhook-redaction";
import { getIntentById, saveIntent } from "../data/provider-orders";
import { insertProviderAudit } from "../data/audit";
import { completeProviderDelivery } from "../../entrega";
import { digestWebhookBody } from "../../../lib/db/webhook-body";

export const VEMPER_EVENT_SOURCE = "vemper";

export type HandleWebhookDeps = {
  db: Pool;
  correlationId: string;
};

export type HandleWebhookResult = {
  /** `stored` = primera vez; `duplicate` = ya procesado; `ignored` = no aplica. */
  outcome: "stored" | "duplicate" | "ignored";
  eventType: string | null;
  orderStatus: string | null;
  deliveryId: string | null;
};

/** Datos mínimos para localizar el intent: `order_id` es NUESTRO id (§5). */
function extractOrderId(payload: Record<string, unknown>): string | null {
  const orderId = payload.order_id;
  if (typeof orderId === "string" && orderId.length > 0) return orderId;
  const orderUuid = payload.order_uuid;
  return typeof orderUuid === "string" && orderUuid.length > 0 ? orderUuid : null;
}

function eventTypeOf(payload: Record<string, unknown>): string | null {
  const status = payload.status;
  if (status === "completed") return "order.completed";
  if (status === "failed") return "order.failed";
  return null;
}

export async function handleVemperWebhook(
  deps: HandleWebhookDeps,
  input: { rawBody: string },
): Promise<HandleWebhookResult> {
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(input.rawBody) as unknown;
  } catch {
    // Body ilegible: se persiste solo hash y tamaño (nunca el texto) y se
    // ignora — reintentar basura no la arregla.
    await storeEvent(deps.db, {
      rawBody: input.rawBody,
      eventType: null,
      externalOrderId: null,
      redacted: null,
      processingError: "json_invalid",
    });
    return { outcome: "ignored", eventType: null, orderStatus: null, deliveryId: null };
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    await storeEvent(deps.db, {
      rawBody: input.rawBody,
      eventType: null,
      externalOrderId: null,
      redacted: null,
      processingError: "payload_not_object",
    });
    return { outcome: "ignored", eventType: null, orderStatus: null, deliveryId: null };
  }
  const payload = parsed as Record<string, unknown>;
  const eventType = eventTypeOf(payload);
  const externalOrderId = extractOrderId(payload);
  await storeEvent(deps.db, {
    rawBody: input.rawBody,
    eventType,
    externalOrderId,
    // Allowlist de diagnóstico: gift_cards (code/pin) y error_message NUNCA
    // se persisten (AC-RED-1).
    redacted: redactVemperWebhookPayload(payload),
    processingError: null,
  });

  if (!eventType || !externalOrderId) {
    return { outcome: "ignored", eventType, orderStatus: null, deliveryId: null };
  }

  // El evento ya estaba procesado ⇒ nada más que hacer (idempotencia).
  const duplicate = await deps.db.query<{ processed_at: Date | null }>(
    `SELECT processed_at FROM webhook_events
     WHERE source = $1 AND event_id = $2`,
    [VEMPER_EVENT_SOURCE, eventIdFor(externalOrderId, eventType)],
  );
  if (duplicate.rows[0]?.processed_at !== null) {
    return { outcome: "duplicate", eventType, orderStatus: String(payload.status), deliveryId: null };
  }

  const intent = await findIntentByIdempotencyKey(deps.db, externalOrderId);
  if (!intent) {
    await markProcessed(deps.db, externalOrderId, eventType, "intent_not_found");
    return { outcome: "stored", eventType, orderStatus: String(payload.status), deliveryId: null };
  }

  const order = normalizeVemperOrder(payload);
  const content = order ? vemperDeliveryContent(order, null) : null;

  if (eventType === "order.failed") {
    await saveIntent(deps.db, intent.id, {
      status: "failed",
      lastError: "orden fallida en el proveedor (webhook)",
      externalOrderId: order?.id ?? intent.externalOrderId,
      correlationId: deps.correlationId,
    });
    await insertProviderAudit(deps.db, {
      action: "provider.fulfillment.failed",
      entityType: "provider_order",
      entityId: intent.id,
      after: { via: "webhook", provider: intent.provider },
      correlationId: deps.correlationId,
    });
    await markProcessed(deps.db, externalOrderId, eventType, null);
    return { outcome: "stored", eventType, orderStatus: "failed", deliveryId: null };
  }

  if (!content) {
    // completed sin gift cards aún: se deja para el sondeo (no se marca error).
    await markProcessed(deps.db, externalOrderId, eventType, "no_content_yet");
    return {
      outcome: "stored",
      eventType,
      orderStatus: order?.status ?? null,
      deliveryId: null,
    };
  }

  const delivered = await completeProviderDelivery(deps.db, {
    providerOrderId: intent.id,
    content,
    externalOrderId: order?.id ?? externalOrderId,
    costTotalUsd: intent.externalCost,
  });
  await markProcessed(deps.db, externalOrderId, eventType, null);
  return {
    outcome: "stored",
    eventType,
    orderStatus: "completed",
    deliveryId: delivered.deliveryId,
  };
}

/** Clave de idempotencia documentada (§7): sin id de evento, `<order_id>:<status>`. */
function eventIdFor(externalOrderId: string, eventType: string): string {
  return `${externalOrderId}:${eventType}`;
}

async function findIntentByIdempotencyKey(
  db: PoolClient | Pool,
  externalOrderId: string,
) {
  const result = await db.query<{ id: string }>(
    `SELECT id FROM provider_orders
     WHERE idempotency_key = $1 OR external_order_id = $1
     ORDER BY created_at ASC LIMIT 1`,
    [externalOrderId],
  );
  const id = result.rows[0]?.id;
  if (!id) return null;
  return getIntentById(db, id);
}

type StoredEventInput = {
  rawBody: string;
  eventType: string | null;
  externalOrderId: string | null;
  redacted: RedactedWebhookBody | null;
  processingError: string | null;
};

async function storeEvent(db: Pool, input: StoredEventInput): Promise<boolean> {
  const eventId =
    input.externalOrderId && input.eventType
      ? eventIdFor(input.externalOrderId, input.eventType)
      : `raw:${Date.now()}`;
  // El hash se calcula sobre los BYTES EXACTOS que verificó el HMAC (AC-HASH-1);
  // el cuerpo no se persiste: `raw_body`/`payload` dejan de escribirse.
  const digest = digestWebhookBody(input.rawBody);
  const result = await db.query(
    `INSERT INTO webhook_events
       (source, event_id, event_type, body_sha256, body_bytes, body_redacted, processing_error)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7)
     ON CONFLICT (source, event_id) DO NOTHING`,
    [
      VEMPER_EVENT_SOURCE,
      eventId,
      input.eventType,
      digest.sha256,
      digest.bytes,
      input.redacted ? JSON.stringify(input.redacted) : null,
      input.processingError,
    ],
  );
  return (result.rowCount ?? 0) === 1;
}

async function markProcessed(
  db: Pool,
  externalOrderId: string,
  eventType: string,
  error: string | null,
): Promise<void> {
  await db.query(
    `UPDATE webhook_events
     SET processed_at = now(), processing_error = $3
     WHERE source = $1 AND event_id = $2`,
    [VEMPER_EVENT_SOURCE, eventIdFor(externalOrderId, eventType), error],
  );
}
