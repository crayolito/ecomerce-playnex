import type { PoolClient } from "pg";
import type { Queryable } from "../../entrega";
import type { ProviderOrderWorkMethods, WorkClient } from "../ports/work-client";
import { buildDeliveryContent, normalizeLine, type NormalizedLine } from "../domain/zonamovie-shape";
import { nextRetryAt, UNKNOWN_MAX_INTENTS } from "../domain/reconcile-window";
import { RESILIENCE_JITTER_RATIO } from "../domain/resilience";
import { saveIntent, type ProviderIntent } from "../data/provider-orders";
import { insertProviderAudit } from "../data/audit";
import { completeProviderDelivery, failProviderDelivery } from "../../entrega";
import {
  normalizeCentralOneOrder,
  extractCentralOneCodes,
} from "../domain/centralone-shape";
import { normalizeHexzOrder, extractHexzCodes } from "../domain/hexz-shape";
import {
  actionRequiredReasonFor,
  buildProviderDeliveryContent,
  isOrderDelivered,
  orderExpectsCodes,
  pickOrderLine,
  terminalFailureCodeFor,
} from "../domain/provider-order-decision";

/**
 * Sondeo de una orden ya creada (Z4.3, sin webhooks): ZonaMovie usa lectura
 * barata (`GET /lines/{id}?credentials=false`) y luego una sola con
 * credenciales; Central One / Hexz sondean `GET /orders/{id}` y, si hay
 * códigos, `GET /orders/{id}/codes`. La entrega la persiste Entrega (cifrada +
 * transición) una sola vez.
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
  outcome: "skipped" | "delivered" | "failed" | "requires_action" | "unknown" | "noop";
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
  if (intent.status === "requires_action") {
    return { ...base, outcome: "skipped", reason: "requires_action" };
  }
  const externalId = intent.externalOrderId;
  if (!externalId) {
    return { ...base, outcome: "skipped", reason: "no_external_id" };
  }

  if (deps.client.kind === "centralone" || deps.client.kind === "hexz") {
    return reconcileApiOrder(deps.client.client, deps, intent, externalId, nowMs, base, deps.client.kind);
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
 * Sondeo Central One / Hexz: `GET /orders/{id}` es la fuente de verdad. Un
 * fallo/atención deja ítem fallido y pedido con `needs_attention` (nunca
 * devuelve dinero a la billetera del comprador); un `completed` entrega los
 * códigos descifrables una sola vez.
 */
async function reconcileApiOrder(
  client: ProviderOrderWorkMethods,
  deps: ReconcileDeps,
  intent: ProviderIntent,
  externalId: string,
  nowMs: number,
  base: { providerOrderId: string },
  providerKind: "centralone" | "hexz",
): Promise<ReconcileResult> {
  const call = await client.getOrder(externalId);
  if (!call.ok) {
    if (call.kind === "business") {
      await failOrder(deps, intent, "order_missing", externalId, "GET /orders/{id} rechazado");
      return { ...base, outcome: "failed", reason: "order_missing" };
    }
    if (call.kind === "config") {
      await failOrder(deps, intent, "config", externalId, "configuración del proveedor inválida (401/403)");
      return { ...base, outcome: "failed", reason: "config" };
    }
    await markPendingProvider(deps, intent, `GET /orders/{id} ${call.kind}`, nowMs);
    return { ...base, outcome: "unknown", reason: call.kind };
  }

  const order =
    providerKind === "centralone"
      ? normalizeCentralOneOrder(call.body)
      : normalizeHexzOrder(call.body);
  if (!order.id && !order.referenceCode) {
    await markPendingProvider(deps, intent, "GET /orders/{id} respuesta ambigua", nowMs);
    return { ...base, outcome: "unknown", reason: "ambiguous" };
  }
  const effectiveExternalId = order.id ?? externalId;
  const line = pickOrderLine(order, intent);

  const required = actionRequiredReasonFor(order);
  if (required) {
    await markRequiresAction(deps, intent, required, effectiveExternalId, providerKind);
    return { ...base, outcome: "requires_action", reason: required };
  }

  const failureCode = terminalFailureCodeFor(order, line);
  if (failureCode) {
    await failOrder(deps, intent, failureCode, effectiveExternalId, `orden fallida en el proveedor (${failureCode})`);
    return { ...base, outcome: "failed", reason: failureCode };
  }

  if (!isOrderDelivered(order, line)) {
    await markPendingProvider(
      deps,
      intent,
      `orden ${order.status ?? "pending"} en el proveedor`,
      nowMs,
    );
    return { ...base, outcome: "unknown", reason: "not_completed" };
  }

  let codes: string[] = [];
  if (orderExpectsCodes(order, line)) {
    codes = [...(line?.codes ?? []), ...order.codes];
    if (typeof client.getOrderCodes === "function") {
      const codesCall = await client.getOrderCodes(effectiveExternalId);
      if (!codesCall.ok) {
        if (codesCall.kind === "transient" || codesCall.kind === "timeout" || codesCall.kind === "rate_limited") {
          await markPendingProvider(deps, intent, `GET /orders/{id}/codes ${codesCall.kind}`, nowMs);
          return { ...base, outcome: "unknown", reason: codesCall.kind };
        }
        await markRequiresAction(deps, intent, "codes_unavailable", effectiveExternalId, providerKind);
        return { ...base, outcome: "requires_action", reason: "codes_unavailable" };
      }
      const extracted =
        providerKind === "centralone"
          ? extractCentralOneCodes(codesCall.body)
          : extractHexzCodes(codesCall.body);
      if (extracted.length > 0) codes = extracted;
    }
    codes = Array.from(new Set(codes));
    if (codes.length === 0) {
      await markPendingProvider(deps, intent, "orden completed sin códigos todavía", nowMs);
      return { ...base, outcome: "unknown", reason: "no_codes" };
    }
  }

  const content = buildProviderDeliveryContent(codes);
  const delivered = await withTx(deps, (c) =>
    completeProviderDelivery(c, {
      providerOrderId: intent.id,
      content,
      externalOrderId: effectiveExternalId,
      costTotalUsd: intent.externalCost,
    }),
  );
  if (delivered.kind === "delivered") {
    return { ...base, outcome: "delivered", reason: "delivered" };
  }
  return { ...base, outcome: "noop", reason: "already_delivered" };
}

async function failOrder(
  deps: ReconcileDeps,
  intent: ProviderIntent,
  reason: string,
  externalOrderId: string | null,
  lastError: string,
): Promise<void> {
  await withTx(deps, async (c) => {
    await failProviderDelivery(c, {
      providerOrderId: intent.id,
      reason,
      externalOrderId,
      status: "failed",
    });
    await saveIntent(c, intent.id, {
      status: "failed",
      lastError,
      externalOrderId,
      nextRetryAt: null,
      correlationId: deps.correlationId,
      responsePayload: { external_order_id: externalOrderId, reason },
    });
    await insertProviderAudit(c, {
      action: "provider.fulfillment.failed",
      entityType: "provider_order",
      entityId: intent.id,
      after: { reason, provider: intent.provider },
      correlationId: deps.correlationId,
    });
  });
}

async function markRequiresAction(
  deps: ReconcileDeps,
  intent: ProviderIntent,
  reason: string,
  externalOrderId: string | null,
  providerKind: string,
): Promise<void> {
  await withTx(deps, async (c) => {
    await failProviderDelivery(c, {
      providerOrderId: intent.id,
      reason,
      externalOrderId,
      status: "requires_action",
    });
    await saveIntent(c, intent.id, {
      lastError: reason,
      externalOrderId,
      nextRetryAt: null,
      correlationId: deps.correlationId,
      responsePayload: { external_order_id: externalOrderId, reason },
    });
    await insertProviderAudit(c, {
      action: "provider.order.requires_action",
      entityType: "provider_order",
      entityId: intent.id,
      after: { reason, provider: providerKind },
      correlationId: deps.correlationId,
    });
  });
}

async function markPendingProvider(
  deps: ReconcileDeps,
  intent: ProviderIntent,
  reason: string,
  nowMs: number,
): Promise<void> {
  const retry = intent.retryCount + 1;
  if (retry >= UNKNOWN_MAX_INTENTS) {
    await withTx(deps, async (c) => {
      await failProviderDelivery(c, {
        providerOrderId: intent.id,
        reason: "provider_unavailable",
        status: "failed",
      });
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
        after: { reason: "max_intents", retry, provider: intent.provider },
        correlationId: deps.correlationId,
      });
    });
    return;
  }
  await withTx(deps, (c) =>
    saveIntent(c, intent.id, {
      status: "unknown",
      lastError: reason,
      retryCount: retry,
      nextRetryAt: nextRetryAt(nowMs, retry, RESILIENCE_JITTER_RATIO),
      correlationId: deps.correlationId,
    }),
  );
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
