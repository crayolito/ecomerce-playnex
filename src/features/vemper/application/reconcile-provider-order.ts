import type { PoolClient } from "pg";
import type { Queryable } from "../../entrega";
import type { VemperWorkMethods, WorkClient } from "../ports/work-client";
import { buildDeliveryContent, normalizeLine, type NormalizedLine } from "../domain/zonamovie-shape";
import { nextRetryAt } from "../domain/reconcile-window";
import { RESILIENCE_JITTER_RATIO } from "../domain/resilience";
import { UNKNOWN_MAX_INTENTS } from "../domain/reconcile-window";
import { saveIntent, type ProviderIntent } from "../data/provider-orders";
import { insertProviderAudit } from "../data/audit";
import { completeProviderDelivery } from "../../entrega";
import { normalizeVemperOrder } from "../domain/vemper-shape";
import { vemperDeliveryContent } from "../domain/vemper-fulfillment";

/**
 * Sondeo de una orden ya creada (Z4.3, sin webhooks): estado barato con
 * `GET /lines/{id}?credentials=false`; credenciales con `GET /lines/{id}` **una
 * sola vez**, al entregar. La entrega la persiste Entrega (cifrada + transición).
 */
export type ReconcileDeps = {
  db: Queryable;
  /** Conexión para la TX corta de persistencia; los tests pasan su TX. */
  pool?: { connect(): Promise<PoolClient> };
  client: WorkClient;
  provider?: string;
  now?: () => number;
  correlationId: string;
};

export type ReconcileResult = {
  outcome: "skipped" | "delivered" | "failed" | "unknown" | "noop";
  reason: string;
  providerOrderId: string;
};

export async function reconcileProviderOrder(
  deps: ReconcileDeps,
  input: { intent: ProviderIntent },
): Promise<ReconcileResult> {
  const intent = input.intent;
  const nowMs = deps.now?.() ?? Date.now();
  const base = { providerOrderId: intent.id };
  if (intent.status === "completed") {
    return { ...base, outcome: "skipped", reason: "completed" };
  }
  if (intent.status === "failed") {
    return { ...base, outcome: "skipped", reason: "terminal" };
  }
  const externalId = intent.externalOrderId;
  if (!externalId) {
    return { ...base, outcome: "skipped", reason: "no_external_id" };
  }

  // U5: Vemper sondea `GET /orders/:id` (sin "barato" separado); ZonaMovie
  // hace lectura barata sin credenciales y luego una sola con credenciales.
  if (deps.client.kind === "vemper") {
    return reconcileVemperOrder(deps.client.client, deps, intent, externalId, nowMs, base);
  }
  const statusCall = await deps.client.client.line(externalId, { credentials: false });
  if (!statusCall.ok) {
    if (statusCall.kind === "business") {
      await withTx(deps, (c) =>
        saveIntent(c, intent.id, {
          status: "failed",
          lastError: "el proveedor no reconoce la línea",
          correlationId: deps.correlationId,
        }),
      );
      return { ...base, outcome: "failed", reason: "line_missing" };
    }
    if (statusCall.kind === "config") {
      await withTx(deps, async (c) => {
        await saveIntent(c, intent.id, {
          status: "failed",
          lastError: "configuración del proveedor inválida (401/403)",
          correlationId: deps.correlationId,
        });
        await insertProviderAudit(c, {
          action: "provider.fulfillment.failed",
          entityType: "provider_order",
          entityId: intent.id,
          after: { kind: statusCall.kind, status: statusCall.status },
          correlationId: deps.correlationId,
        });
      });
      return { ...base, outcome: "failed", reason: "config" };
    }
    await markPending(deps, intent, `GET /lines/{id} ${statusCall.kind}`, nowMs, "unknown");
    return { ...base, outcome: "unknown", reason: statusCall.kind };
  }

  const line = normalizeLine(statusCall.body);
  if (!line) {
    await markPending(deps, intent, "GET /lines/{id} respuesta ambigua", nowMs, "unknown");
    return { ...base, outcome: "unknown", reason: "ambiguous" };
  }
  if (line.isBanned === true) {
    await withTx(deps, (c) =>
      saveIntent(c, intent.id, {
        status: "failed",
        lastError: "línea deshabilitada por el proveedor (banned)",
        externalOrderId: line.id,
        correlationId: deps.correlationId,
      }),
    );
    return { ...base, outcome: "failed", reason: "banned" };
  }
  if (line.isActive === false) {
    await markPending(deps, intent, "línea inactiva, se reintenta", nowMs, "unknown");
    return { ...base, outcome: "unknown", reason: "inactive" };
  }

  const withCredentials = await deps.client.client.line(externalId);
  if (!withCredentials.ok) {
    if (withCredentials.kind === "config") {
      await withTx(deps, (c) =>
        saveIntent(c, intent.id, {
          status: "failed",
          lastError: "sin permiso de credenciales en la clave (403)",
          correlationId: deps.correlationId,
        }),
      );
      return { ...base, outcome: "failed", reason: "credentials_forbidden" };
    }
    await markPending(deps, intent, `GET /lines/{id} ${withCredentials.kind}`, nowMs, "unknown");
    return { ...base, outcome: "unknown", reason: withCredentials.kind };
  }
  const full = normalizeLine(withCredentials.body) ?? line;
  const content = buildDeliveryContent(full);
  if (!content) {
    await markPending(deps, intent, "línea sin credenciales todavía", nowMs, "unknown");
    return { ...base, outcome: "unknown", reason: "no_credentials" };
  }

  const delivered = await withTx(deps, (c) =>
    completeProviderDelivery(c, {
      providerOrderId: intent.id,
      content,
      externalOrderId: full.id,
      costTotalUsd: intent.externalCost,
    }),
  );
  if (delivered.kind === "delivered") {
    return { ...base, outcome: "delivered", reason: "delivered" };
  }
  return { ...base, outcome: "noop", reason: "already_delivered" };
}

/**
 * Sondeo Vemper (U5): `GET /orders/:id` con el id que devolvió el create (NV-1:
 * adapter funciona con `id` o `external_order_id`; guardamos `id`). Completed
 * con gift cards ⇒ entrega cifrada una sola vez; pending/processing ⇒ unknown
 * con backoff; failed ⇒ terminal con auditoría (el saldo lo devuelve el proveedor).
 */
async function reconcileVemperOrder(
  vemper: VemperWorkMethods,
  deps: ReconcileDeps,
  intent: ProviderIntent,
  externalId: string,
  nowMs: number,
  base: { providerOrderId: string },
): Promise<ReconcileResult> {
  const call = await vemper.getOrder(externalId);
  if (!call.ok) {
    if (call.kind === "business") {
      await withTx(deps, (c) =>
        saveIntent(c, intent.id, {
          status: "failed",
          lastError: "el proveedor no reconoce la orden",
          correlationId: deps.correlationId,
        }),
      );
      return { ...base, outcome: "failed", reason: "order_missing" };
    }
    if (call.kind === "config") {
      await withTx(deps, (c) =>
        saveIntent(c, intent.id, {
          status: "failed",
          lastError: "configuración del proveedor inválida (401/403)",
          correlationId: deps.correlationId,
        }),
      );
      return { ...base, outcome: "failed", reason: "config" };
    }
    await markPending(deps, intent, `GET /orders/{id} ${call.kind}`, nowMs, "unknown");
    return { ...base, outcome: "unknown", reason: call.kind };
  }

  const order = normalizeVemperOrder(call.body);
  if (!order || !order.id) {
    await markPending(deps, intent, "GET /orders/{id} respuesta ambigua", nowMs, "unknown");
    return { ...base, outcome: "unknown", reason: "ambiguous" };
  }
  if (order.status === "failed") {
    await withTx(deps, (c) =>
      saveIntent(c, intent.id, {
        status: "failed",
        lastError: "orden fallida en el proveedor (saldo devuelto por el proveedor)",
        externalOrderId: order.id ?? externalId,
        correlationId: deps.correlationId,
      }),
    );
    return { ...base, outcome: "failed", reason: "provider_failed" };
  }
  if (order.status !== "completed") {
    await markPending(deps, intent, `orden ${order.status ?? "pending"} en el proveedor`, nowMs, "unknown");
    return { ...base, outcome: "unknown", reason: "not_completed" };
  }

  const content = vemperDeliveryContent(order, null);
  if (!content) {
    await markPending(deps, intent, "orden completed sin gift cards aún", nowMs, "unknown");
    return { ...base, outcome: "unknown", reason: "no_content" };
  }

  const delivered = await withTx(deps, (c) =>
    completeProviderDelivery(c, {
      providerOrderId: intent.id,
      content,
      externalOrderId: order.id ?? externalId,
      costTotalUsd: intent.externalCost,
    }),
  );
  if (delivered.kind === "delivered") {
    return { ...base, outcome: "delivered", reason: "delivered" };
  }
  return { ...base, outcome: "noop", reason: "already_delivered" };
}

async function markPending(
  deps: ReconcileDeps,
  intent: ProviderIntent,
  reason: string,
  nowMs: number,
  status: "unknown",
): Promise<void> {
  const retry = intent.retryCount + 1;
  // Agotamiento (7.2): con la escala de backoff recorrida el encargo deja de
  // sondearse y pasa a `failed` con alerta deduplicada; entra a la cola admin.
  if (status === "unknown" && retry >= UNKNOWN_MAX_INTENTS) {
    await withTx(deps, async (c) => {
      await saveIntent(c, intent.id, {
        status: "failed",
        lastError: `sin respuesta del proveedor tras ${retry} intentos: ${reason}`,
        retryCount: retry,
        nextRetryAt: null,
        correlationId: deps.correlationId,
      });
      await insertProviderAudit(c, {
        action: "provider.fulfillment.failed",
        entityType: "provider_order",
        entityId: intent.id,
        after: { reason: "max_intents", retry, correlationId: deps.correlationId },
        correlationId: deps.correlationId,
      });
    });
    return;
  }
  await withTx(deps, (c) =>
    saveIntent(c, intent.id, {
      status,
      lastError: reason,
      retryCount: retry,
      nextRetryAt: nextRetryAt(nowMs, retry, RESILIENCE_JITTER_RATIO),
      correlationId: deps.correlationId,
    }),
  );
}

/**
 * Persistencia en una TX corta (INV-1: el HTTP ya ocurrió). Sin `pool` se usa la
 * conexión del caller (tests con TX abierta), que es la misma semántica.
 */
async function withTx<T>(deps: ReconcileDeps, fn: (db: Queryable) => Promise<T>): Promise<T> {
  if (!deps.pool) return fn(deps.db);
  const connection = await deps.pool.connect();
  try {
    await connection.query("BEGIN");
    const out = await fn(connection);
    await connection.query("COMMIT");
    return out;
  } catch (error) {
    await connection.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    connection.release();
  }
}

export type { NormalizedLine };
