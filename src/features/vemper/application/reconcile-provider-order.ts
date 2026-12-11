import type { PoolClient } from "pg";
import type { Queryable } from "../../entrega/data/db";
import type { ZonaMovieClient } from "../ports/zonamovie-client";
import { buildDeliveryContent, normalizeLine, type NormalizedLine } from "../domain/zonamovie-shape";
import { nextRetryAt } from "../domain/reconcile-window";
import { RESILIENCE_JITTER_RATIO } from "../domain/resilience";
import { saveIntent, type ProviderIntent } from "../data/provider-orders";
import { insertProviderAudit } from "../data/audit";
import { completeProviderDelivery } from "../../entrega/application/complete-provider-delivery";

/**
 * Sondeo de una orden ya creada (Z4.3, sin webhooks): estado barato con
 * `GET /lines/{id}?credentials=false`; credenciales con `GET /lines/{id}` **una
 * sola vez**, al entregar. La entrega la persiste Entrega (cifrada + transición).
 */
export type ReconcileDeps = {
  db: Queryable;
  /** Conexión para la TX corta de persistencia; los tests pasan su TX. */
  pool?: { connect(): Promise<PoolClient> };
  client: Pick<ZonaMovieClient, "line">;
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

  const statusCall = await deps.client.line(externalId, { credentials: false });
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

  const withCredentials = await deps.client.line(externalId);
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

async function markPending(
  deps: ReconcileDeps,
  intent: ProviderIntent,
  reason: string,
  nowMs: number,
  status: "unknown",
): Promise<void> {
  const retry = intent.retryCount + 1;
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
