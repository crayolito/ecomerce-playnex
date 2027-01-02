/**
 * Procesamiento de webhooks de Central One y Hexz: la firma ya se verificó en
 * la ruta; acá se deduplica por `event_id` (UNIQUE(source, event_id)), se
 * ubica el intent por referencia interna/externa y se reconcilia contra la API
 * (`GET /orders/{id}` + códigos). El cuerpo del aviso NUNCA entraga códigos ni
 * importes: es solo un disparador idempotente del sondeo.
 */
import type { Pool, PoolClient } from "pg";

import type { Queryable } from "../../entrega";
import { getIntentById } from "../data/provider-orders";
import { getProviderAccount } from "../data/provider-accounts";
import { providerWorkClient } from "./provider-client";
import { reconcileProviderOrder, type ReconcileResult } from "./reconcile-provider-order";
import { digestWebhookBody } from "../../../lib/db/webhook-body";
import type { WorkClient } from "../ports/work-client";

export type ProviderWebhookKind = "centralone" | "hexz";

export type HandleProviderWebhookDeps = {
  db: Queryable;
  /** Pool para la TX corta de reconciliación (los tests pueden usar `db`). */
  pool?: { connect(): Promise<PoolClient> };
  /** Inyectable en tests; en producción se despacha por la cuenta proveedor. */
  client?: WorkClient;
  correlationId: string;
  now?: () => number;
};

export type HandleProviderWebhookResult = {
  outcome: "stored" | "duplicate" | "ignored";
  eventType: string | null;
  orderStatus: string | null;
  deliveryId: string | null;
  reconcile?: ReconcileResult["outcome"];
  reason?: string;
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function str(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

function extractOrderPayload(payload: Record<string, unknown>): Record<string, unknown> | null {
  return asRecord(payload.order) ?? asRecord(payload.data);
}

function extractIdentifiers(payload: Record<string, unknown>): string[] {
  const order = extractOrderPayload(payload);
  const candidates = [
    str(order?.id),
    str(order?.reference_code),
    str(order?.idempotency_key),
    str(payload.order_id),
    str(payload.reference_code),
    str(payload.idempotency_key),
  ];
  return Array.from(new Set(candidates.filter((v): v is string => Boolean(v))));
}

function extractEventType(payload: Record<string, unknown>, headerEvent: string | null): string | null {
  const event = str(payload.event) ?? str(payload.event_type) ?? headerEvent;
  return event;
}

/** Allowlist de diagnóstico: nada de códigos, PINs ni datos de jugador. */
function redactProviderPayload(payload: Record<string, unknown>): Record<string, unknown> {
  const order = extractOrderPayload(payload);
  const out: Record<string, unknown> = {};
  const event = str(payload.event) ?? str(payload.event_type);
  if (event) out.event = event;
  const eventId = str(payload.event_id);
  if (eventId) out.event_id = eventId;
  const sequence = payload.sequence;
  if (typeof sequence === "number") out.sequence = sequence;
  if (order) {
    const orderOut: Record<string, unknown> = {};
    const id = str(order.id);
    if (id) orderOut.id = id;
    const reference = str(order.reference_code);
    if (reference) orderOut.reference_code = reference;
    const status = str(order.status);
    if (status) orderOut.status = status;
    const idempotencyKey = str(order.idempotency_key);
    if (idempotencyKey) orderOut.idempotency_key = idempotencyKey;
    out.order = orderOut;
  }
  return out;
}

async function storeEvent(
  db: Queryable,
  input: {
    source: ProviderWebhookKind;
    eventId: string;
    eventType: string | null;
    rawBody: string;
    redacted: Record<string, unknown>;
    processingError: string | null;
  },
): Promise<boolean> {
  const digest = digestWebhookBody(input.rawBody);
  const result = await db.query(
    `INSERT INTO webhook_events
       (source, event_id, event_type, body_sha256, body_bytes, body_redacted, processing_error)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7)
     ON CONFLICT (source, event_id) DO NOTHING`,
    [
      input.source,
      input.eventId,
      input.eventType,
      digest.sha256,
      digest.bytes,
      JSON.stringify(input.redacted),
      input.processingError,
    ],
  );
  return (result.rowCount ?? 0) === 1;
}

async function markProcessed(
  db: Queryable,
  source: ProviderWebhookKind,
  eventId: string,
  error: string | null,
): Promise<void> {
  await db.query(
    `UPDATE webhook_events
     SET processed_at = now(), processing_error = $3
     WHERE source = $1 AND event_id = $2`,
    [source, eventId, error],
  );
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function findIntentByIdentifiers(
  db: Queryable,
  provider: ProviderWebhookKind,
  identifiers: string[],
): Promise<{ id: string } | null> {
  if (identifiers.length === 0) return null;
  const uuidIdentifiers = identifiers.filter((value) => UUID_PATTERN.test(value));
  // Cada rama usa un índice distinto (provider+idempotency, provider+external o PK)
  // en vez de `id::text = ANY(...)`, que anulaba el índice de igualdad por uuid.
  const result = await db.query<{ id: string }>(
    `SELECT id FROM (
       SELECT id, created_at FROM provider_orders
        WHERE provider = $1 AND idempotency_key = ANY($2::text[])
       UNION ALL
       SELECT id, created_at FROM provider_orders
        WHERE provider = $1 AND external_order_id IS NOT NULL
          AND external_order_id = ANY($2::text[])
       UNION ALL
       SELECT id, created_at FROM provider_orders
        WHERE provider = $1 AND id = ANY($3::uuid[])
     ) matches
     ORDER BY created_at ASC
     LIMIT 1`,
    [provider, identifiers, uuidIdentifiers],
  );
  const id = result.rows[0]?.id;
  return id ? { id } : null;
}

export async function handleProviderWebhook(
  deps: HandleProviderWebhookDeps,
  input: {
    provider: ProviderWebhookKind;
    rawBody: string;
    eventIdHeader?: string | null;
    eventHeader?: string | null;
  },
): Promise<HandleProviderWebhookResult> {
  const source = input.provider;
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(input.rawBody) as unknown;
  } catch {
    const eventId = str(input.eventIdHeader) ?? `raw:${Date.now()}`;
    await storeEvent(deps.db, {
      source,
      eventId,
      eventType: null,
      rawBody: input.rawBody,
      redacted: {},
      processingError: "json_invalid",
    });
    return { outcome: "ignored", eventType: null, orderStatus: null, deliveryId: null };
  }
  const payload = asRecord(parsed);
  if (!payload) {
    const eventId = str(input.eventIdHeader) ?? `raw:${Date.now()}`;
    await storeEvent(deps.db, {
      source,
      eventId,
      eventType: null,
      rawBody: input.rawBody,
      redacted: {},
      processingError: "payload_not_object",
    });
    return { outcome: "ignored", eventType: null, orderStatus: null, deliveryId: null };
  }

  const eventType = extractEventType(payload, str(input.eventHeader));
  const eventId =
    str(input.eventIdHeader) ?? str(payload.event_id) ?? `raw:${Date.now()}`;
  const identifiers = extractIdentifiers(payload);

  const inserted = await storeEvent(deps.db, {
    source,
    eventId,
    eventType,
    rawBody: input.rawBody,
    redacted: redactProviderPayload(payload),
    processingError: null,
  });
  if (!inserted) {
    return {
      outcome: "duplicate",
      eventType,
      orderStatus: null,
      deliveryId: null,
    };
  }

  if (!eventType) {
    await markProcessed(deps.db, source, eventId, "event_type_missing");
    return { outcome: "ignored", eventType: null, orderStatus: null, deliveryId: null };
  }

  const orderPayload = extractOrderPayload(payload);
  const bodyOrderStatus = str(orderPayload?.status) ?? null;

  const found = await findIntentByIdentifiers(deps.db, source, identifiers);
  if (!found) {
    await markProcessed(deps.db, source, eventId, "intent_not_found");
    return {
      outcome: "stored",
      eventType,
      orderStatus: bodyOrderStatus,
      deliveryId: null,
    };
  }

  const intent = await getIntentById(deps.db, found.id);
  if (!intent) {
    await markProcessed(deps.db, source, eventId, "intent_not_found");
    return { outcome: "stored", eventType, orderStatus: bodyOrderStatus, deliveryId: null };
  }

  let client = deps.client;
  if (!client) {
    const account = await getProviderAccount(deps.db, intent.provider || source);
    if (!account) {
      await markProcessed(deps.db, source, eventId, "provider_account_not_found");
      return {
        outcome: "stored",
        eventType,
        orderStatus: bodyOrderStatus,
        deliveryId: null,
        reconcile: "skipped",
        reason: "provider_account_not_found",
      };
    }
    client = providerWorkClient(
      { provider: account.provider, costCurrency: account.costCurrency },
      deps.correlationId,
      deps.db,
    );
  }

  const reconciled = await reconcileProviderOrder(
    {
      db: deps.db,
      pool: deps.pool as { connect(): Promise<PoolClient> } | undefined,
      client,
      now: deps.now,
      correlationId: deps.correlationId,
    },
    { intent },
  );

  const processedError =
    reconciled.outcome === "unknown" ? reconciled.reason : null;
  await markProcessed(deps.db, source, eventId, processedError);

  return {
    outcome: "stored",
    eventType,
    orderStatus: bodyOrderStatus,
    deliveryId: null,
    reconcile: reconciled.outcome,
    reason: reconciled.reason,
  };
}

export type { Pool };
