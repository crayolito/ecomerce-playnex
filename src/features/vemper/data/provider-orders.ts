import type { Queryable } from "../../entrega";
import { insertProviderAudit } from "./audit";

/**
 * Intent de fulfillment (`provider_orders`). El intent lo inserta Entrega en su
 * TX-Release (A-2); acá solo se ejecuta, se reclama con CAS y se reprograma.
 */
export type ProviderIntent = {
  id: string;
  orderItemId: string;
  orderId: string;
  provider: string;
  status:
    | "pending"
    | "processing"
    | "completed"
    | "failed"
    | "unknown"
    | "requires_action";
  attemptNo: number;
  idempotencyKey: string;
  externalOrderId: string | null;
  retryCount: number;
  nextRetryAt: string | null;
  lastError: string | null;
  correlationId: string | null;
  /** Último intento registrado (para la ventana de idempotencia). */
  lastAttemptAt: string;
  variantId: string | null;
  externalPriceId: string | null;
  /** Costo USD del plan en el espejo (para `cost_total_usd` al cerrar). */
  externalCost: string | null;
  /** Cantidad comprada (`order_items.quantity`, ≥1 por CHECK). */
  quantity: number;
  /** Datos del comprador ya validados en checkout (keys reales del proveedor). */
  inputData: Record<string, unknown>;
};

type Row = {
  id: string;
  order_item_id: string;
  order_id: string;
  provider: string;
  status: ProviderIntent["status"];
  attempt_no: number;
  idempotency_key: string;
  external_order_id: string | null;
  retry_count: number;
  next_retry_at: string | null;
  last_error: string | null;
  correlation_id: string | null;
  last_attempt_at: string;
  variant_id: string | null;
  external_price_id: string | null;
  external_cost: string | null;
  quantity: number;
  input_data: unknown;
};

const SELECT_INTENT = `
SELECT po.id, po.order_item_id, oi.order_id, po.provider, po.status, po.attempt_no,
       po.idempotency_key, po.external_order_id, po.retry_count, po.next_retry_at,
       po.last_error, po.correlation_id, po.updated_at AS last_attempt_at,
       oi.variant_id, pv.external_price_id, pv.cost AS external_cost,
       oi.quantity, oi.input_data
FROM provider_orders po
JOIN order_items oi ON oi.id = po.order_item_id
LEFT JOIN product_variants v ON v.id = oi.variant_id
LEFT JOIN provider_variants pv ON pv.id = v.provider_variant_id`;

function toIntent(row: Row): ProviderIntent {
  return {
    id: row.id,
    orderItemId: row.order_item_id,
    orderId: row.order_id,
    provider: row.provider,
    status: row.status,
    attemptNo: row.attempt_no,
    idempotencyKey: row.idempotency_key,
    externalOrderId: row.external_order_id,
    retryCount: row.retry_count,
    nextRetryAt: row.next_retry_at,
    lastError: row.last_error,
    correlationId: row.correlation_id,
    lastAttemptAt: row.last_attempt_at,
    variantId: row.variant_id,
    externalPriceId: row.external_price_id,
    externalCost: row.external_cost,
    quantity: row.quantity,
    inputData: isRecord(row.input_data) ? row.input_data : {},
  };
}

export async function findIntentForItem(
  db: Queryable,
  provider: string,
  orderItemId: string,
): Promise<ProviderIntent | null> {
  const result = await db.query<Row>(
    `${SELECT_INTENT} WHERE po.provider = $1 AND po.order_item_id = $2
     ORDER BY po.created_at DESC LIMIT 1`,
    [provider, orderItemId],
  );
  const row = result.rows[0];
  return row ? toIntent(row) : null;
}

export async function getIntentById(
  db: Queryable,
  providerOrderId: string,
): Promise<ProviderIntent | null> {
  const result = await db.query<Row>(`${SELECT_INTENT} WHERE po.id = $1`, [providerOrderId]);
  const row = result.rows[0];
  return row ? toIntent(row) : null;
}

/**
 * Reclamo atómico `pending → processing`: si otro worker ya lo tomó, no hay
 * efecto (dos workers, una sola creación). `completed`/`failed` no se reclaman.
 */
export async function claimIntent(db: Queryable, providerOrderId: string): Promise<boolean> {
  const result = await db.query(
    `UPDATE provider_orders
     SET status = 'processing', updated_at = now()
     WHERE id = $1 AND status = 'pending'`,
    [providerOrderId],
  );
  return (result.rowCount ?? 0) === 1;
}

/** Reclamo para sondeo: acepta `pending|processing|unknown` (nunca `completed` ni `requires_action`). */
export async function claimForWork(db: Queryable, providerOrderId: string): Promise<boolean> {
  const result = await db.query(
    `UPDATE provider_orders
     SET status = 'processing', updated_at = now()
     WHERE id = $1 AND status = ANY(ARRAY['pending','processing','unknown'])`,
    [providerOrderId],
  );
  return (result.rowCount ?? 0) === 1;
}

/**
 * Corte por edad (encargo resiliencia): las órdenes vivas (`pending`,
 * `processing`, `unknown`) cuyo último intento real supera la edad máxima del
 * proveedor pasan a `requires_action` con alerta de auditoría. Dejan de
 * sondearse automáticamente y quedan en la cola admin. Nunca se borran y
 * `requires_action` no se reclama: el camino de reembolso es humano.
 * Devuelve los ids tocados (para el resumen del tick y la alerta).
 */
export async function expireAgedIntents(
  db: Queryable,
  provider: string,
  input: { maxAgeMinutes: number; now: Date; correlationId: string },
): Promise<string[]> {
  const result = await db.query<{ id: string }>(
    `WITH aged AS (
       SELECT id
       FROM provider_orders
       WHERE provider = $1
         AND status IN ('pending', 'processing', 'unknown')
         AND updated_at < $2::timestamptz - make_interval(mins => $3::int)
       ORDER BY updated_at ASC
       LIMIT 100
       FOR UPDATE SKIP LOCKED
     )
     UPDATE provider_orders po
     SET status = 'requires_action',
         next_retry_at = NULL,
         last_error = 'edad maxima superada: requiere accion',
         updated_at = now()
     FROM aged
     WHERE po.id = aged.id
     RETURNING po.id`,
    [provider, input.now.toISOString(), Math.max(1, Math.trunc(input.maxAgeMinutes))],
  );
  const ids = result.rows.map((row) => row.id);
  for (const id of ids) {
    await insertProviderAudit(db, {
      action: "provider.order.requires_action",
      entityType: "provider_order",
      entityId: id,
      after: { provider, correlationId: input.correlationId },
      correlationId: input.correlationId,
    });
  }
  return ids;
}

/**
 * Reclamo para el tick (Z4.1): `pending|processing|unknown` vencidos, con
 * `FOR UPDATE SKIP LOCKED` y vuelta a `processing`. Dos workers no se pisan.
 */
export async function claimDueForRetry(
  db: Queryable,
  provider: string,
  input: { limit: number; now: Date },
): Promise<string[]> {
  const result = await db.query<{ id: string }>(
    `UPDATE provider_orders po
     SET status = 'processing', updated_at = now()
     FROM (
       SELECT id FROM provider_orders
       WHERE provider = $1
         AND status = ANY(ARRAY['pending','processing','unknown'])
         AND next_retry_at IS NOT NULL
         AND next_retry_at <= $2
       ORDER BY next_retry_at ASC
       LIMIT $3
       FOR UPDATE SKIP LOCKED
     ) due
     WHERE po.id = due.id
     RETURNING po.id`,
    [provider, input.now, input.limit],
  );
  return result.rows.map((row) => row.id);
}

export type IntentPatch = {
  status?: ProviderIntent["status"];
  externalOrderId?: string | null;
  lastError?: string | null;
  retryCount?: number;
  nextRetryAt?: Date | null;
  requestPayload?: unknown;
  responsePayload?: unknown;
  correlationId?: string | null;
  costTotalUsd?: string | null;
};

/** Patch de columnas con allowlist (nunca el body entero a ciegas). */
export async function saveIntent(
  db: Queryable,
  providerOrderId: string,
  patch: IntentPatch,
): Promise<void> {
  const sets: string[] = ["updated_at = now()"];
  const values: unknown[] = [providerOrderId];
  const add = (column: string, value: unknown, cast?: string) => {
    values.push(value);
    sets.push(`${column} = $${values.length}${cast ?? ""}`);
  };
  if (patch.status !== undefined) add("status", patch.status);
  if (patch.externalOrderId !== undefined) add("external_order_id", patch.externalOrderId);
  if (patch.lastError !== undefined) add("last_error", patch.lastError);
  if (patch.retryCount !== undefined) add("retry_count", patch.retryCount);
  if (patch.nextRetryAt !== undefined) add("next_retry_at", patch.nextRetryAt);
  if (patch.requestPayload !== undefined) add("request_payload", JSON.stringify(patch.requestPayload), "::jsonb");
  if (patch.responsePayload !== undefined) {
    add("response_payload", JSON.stringify(patch.responsePayload), "::jsonb");
  }
  if (patch.correlationId !== undefined) add("correlation_id", patch.correlationId);
  if (patch.costTotalUsd !== undefined) add("cost_total_usd", patch.costTotalUsd, "::numeric");
  await db.query(`UPDATE provider_orders SET ${sets.join(", ")} WHERE id = $1`, values);
}

/** Reintentos vivos por ítem (excluye el propio y los cerrados). */
export async function hasLiveIntentForItem(
  db: Queryable,
  orderItemId: string,
  excludeId: string,
): Promise<boolean> {
  const result = await db.query<{ exists: boolean }>(
    `SELECT EXISTS (
       SELECT 1 FROM provider_orders
       WHERE order_item_id = $1 AND id <> $2
         AND status = ANY(ARRAY['processing','unknown','completed'])
     ) AS exists`,
    [orderItemId, excludeId],
  );
  return result.rows[0]?.exists === true;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
