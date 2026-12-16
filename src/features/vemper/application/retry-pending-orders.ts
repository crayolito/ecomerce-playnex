import type { PoolClient } from "pg";
import type { Queryable } from "../../entrega";
import {
  claimDueForRetry,
  claimForWork,
  getIntentById,
} from "../data/provider-orders";
import { createProviderOrder, type CreateProviderOrderDeps } from "./create-provider-order";
import { reconcileProviderOrder, type ReconcileResult } from "./reconcile-provider-order";
import { createReconcileScanner } from "./reconcile-scan-cache";
import type { WorkClient } from "../ports/work-client";

/**
 * Tick de reintento (Z4.2): reclama lote acotado (`FOR UPDATE SKIP LOCKED`) y
 * despacha según haya o no línea externa. `unknown` nunca se abandona: sigue
 * sondeando con backoff tope 120 min. Este tick **no** crea la orden si el
 * intent no la tiene y la ventana exige reconciliar: eso lo decide el dominio.
 */
export type RetryDeps = {
  db: Queryable;
  /** TX propia para la persistencia; sin él se usa `db` (caller en TX). */
  pool?: { connect(): Promise<PoolClient> };
  client: WorkClient;
  provider?: string;
  now?: () => number;
  correlationId: string;
  limit?: number;
  /** TTL del snapshot compartido de scan (`ms`); por defecto el del scanner. */
  reconcileScanTtlMs?: number;
};

export type RetryBatchResult = {
  claimed: number;
  created: number;
  reconciled: number;
  deferred: number;
  failed: number;
  unknown: number;
  skipped: number;
};

export const RETRY_BATCH_LIMIT = 50;

export async function retryPendingOrders(deps: RetryDeps): Promise<RetryBatchResult> {
  const provider = deps.provider ?? "zonamovie";
  const clock = deps.now ?? Date.now;
  const nowMs = clock();
  const limit = Math.min(RETRY_BATCH_LIMIT, Math.max(1, deps.limit ?? RETRY_BATCH_LIMIT));

  const ids = await claimDueForRetry(deps.db, provider, { limit, now: new Date(nowMs) });
  const result: RetryBatchResult = {
    claimed: ids.length,
    created: 0,
    reconciled: 0,
    deferred: 0,
    failed: 0,
    unknown: 0,
    skipped: 0,
  };

  const reconcileScan =
    deps.client.kind === "zonamovie"
      ? createReconcileScanner(deps.client.client, {
          now: clock,
          ...(deps.reconcileScanTtlMs === undefined ? {} : { ttlMs: deps.reconcileScanTtlMs }),
        })
      : undefined;
  const createDeps: CreateProviderOrderDeps = {
    db: deps.db,
    client: deps.client,
    provider,
    now: () => nowMs,
    correlationId: deps.correlationId,
    ...(reconcileScan ? { reconcileScan } : {}),
  };

  for (const id of ids) {
    const intent = await getIntentById(deps.db, id);
    if (!intent || intent.status === "completed" || intent.status === "failed") {
      result.skipped += 1;
      continue;
    }
    if (!intent.externalOrderId) {
      // Sin línea: el create hace su propio CAS y decide ventana/reconciliación.
      // El estado ya es `processing`; el create exige `pending`, así que se
      // devuelve a pending para no crear dos veces fuera de su guard.
      await deps.db.query(
        `UPDATE provider_orders SET status = 'pending', updated_at = now()
         WHERE id = $1 AND status = 'processing'`,
        [id],
      );
      const created = await createProviderOrder(createDeps, { orderItemId: intent.orderItemId });
      countCreate(result, created.outcome);
      continue;
    }
    if (!(await claimForWork(deps.db, id))) {
      result.skipped += 1;
      continue;
    }
    const reconciled: ReconcileResult = await reconcileProviderOrder(
      {
        db: deps.db,
        pool: deps.pool,
        client: deps.client,
        provider,
        now: () => nowMs,
        correlationId: deps.correlationId,
      },
      { intent },
    );
    countReconcile(result, reconciled.outcome);
  }
  return result;
}

function countCreate(result: RetryBatchResult, outcome: string): void {
  if (outcome === "created") result.created += 1;
  else if (outcome === "reconciled") result.reconciled += 1;
  else if (outcome === "unknown") result.unknown += 1;
  else if (outcome === "failed") result.failed += 1;
  else if (outcome === "deferred") result.deferred += 1;
  else result.skipped += 1;
}

function countReconcile(result: RetryBatchResult, outcome: string): void {
  if (outcome === "delivered" || outcome === "noop") result.reconciled += 1;
  else if (outcome === "failed") result.failed += 1;
  else if (outcome === "unknown") result.unknown += 1;
  else result.skipped += 1;
}
