import type { PoolClient } from "pg";
import type { Queryable } from "../../entrega/data/db";
import type { ZonaMovieClient } from "../ports/zonamovie-client";
import { normalizeCreditsBalance, normalizePlans, asRecord } from "../domain/zonamovie-shape";
import { creditsToUsd } from "../domain/credit-cost";
import { finishSyncRun, startSyncRun } from "../data/provider-sync-runs";
import {
  markMissingVariants,
  propagateCostsToProductVariants,
  upsertProviderVariants,
  type ProviderVariantUpsert,
} from "../data/provider-variants";
import { getProviderAccount, saveProviderBalance } from "../data/provider-accounts";
import { hasRecentProviderAudit, insertProviderAudit } from "../data/audit";

/** Conexión dedicada: el advisory lock vive en la sesión, no en el pool. */
export type SyncDeps = {
  pool: { connect(): Promise<PoolClient> };
  client: Pick<ZonaMovieClient, "plans" | "credits">;
  provider?: string;
  correlationId: string;
  now?: () => Date;
};

export type SyncResult = {
  provider: string;
  status: "ok" | "failed" | "skipped";
  reason: "in_progress" | "not_configured" | null;
  itemsSeen: number;
  itemsChanged: number;
  missing: number;
  propagated: number;
  /** Planes descartados por costo no derivable (INV-6: si no hay costo, no se publica). */
  skippedPlans: number;
  balance: number | null;
  error: string | null;
};

/**
 * Sync del catálogo de créditos + saldo (Z2 / AC-V2, AC-V3, AC-V4).
 * - Un solo sync por proveedor a la vez (advisory lock compartido con el tick).
 * - `INV-8`: escribe SÓLO el espejo (`provider_variants`) y el costo de variantes
 *   vinculadas; nunca habilita ni publica nada.
 * - `/plans` caído = sync fallido sin escribir (el espejo queda como estaba).
 *   `/credits` caído = sync ok con saldo `null`: desconocido ≠ cero.
 */
export async function runProviderSync(deps: SyncDeps): Promise<SyncResult> {
  const provider = deps.provider ?? "zonamovie";
  const now = deps.now ?? (() => new Date());
  const base: SyncResult = {
    provider,
    status: "skipped",
    reason: null,
    itemsSeen: 0,
    itemsChanged: 0,
    missing: 0,
    propagated: 0,
    skippedPlans: 0,
    balance: null,
    error: null,
  };

  const connection = await deps.pool.connect();
  let locked = false;
  let runId: string | null = null;
  try {
    const lock = await connection.query<{ locked: boolean }>(
      `SELECT pg_try_advisory_lock(hashtext($1)) AS locked`,
      [`${provider}:sync`],
    );
    locked = lock.rows[0]?.locked === true;
    if (!locked) return { ...base, reason: "in_progress" };

    const account = await getProviderAccount(connection, provider);
    if (!account) return { ...base, reason: "not_configured" };
    if (account.costCurrency !== "CREDITS") {
      return {
        ...base,
        status: "failed",
        error: "el sync en créditos no aplica a un proveedor con costo en USD",
      };
    }

    runId = await startSyncRun(connection, provider);
    const startedAt = now();

    const plansCall = await deps.client.plans();
    if (!plansCall.ok) {
      throw new SyncFailure(`GET /plans ${plansCall.kind}`, plansCall.kind);
    }
    const plans = normalizePlans(plansCall.body);

    // El saldo no bloquea el catálogo: si falla, se persiste `null` (desconocido).
    const creditsCall = await deps.client.credits();
    const balanceView = creditsCall.ok ? normalizeCreditsBalance(creditsCall.body) : null;

    const upserts: ProviderVariantUpsert[] = [];
    let skippedPlans = 0;
    for (const plan of plans) {
      const cost = creditsToUsd(plan.credits, account.creditsUsdRate);
      if (cost === null) {
        skippedPlans += 1;
        continue;
      }
      const raw = asRecord(plan.raw);
      upserts.push({
        externalPriceId: plan.externalPriceId,
        externalProductId: null,
        externalTitle: plan.title,
        externalName: plan.title,
        cost,
        stock: null,
        isActive: raw?.is_active !== false,
        additionalFields: {
          ...plan.additionalFields,
          is_trial: plan.isTrial,
          max_connections: plan.maxConnections,
        },
        raw: plan.raw,
        costSourceAmount: String(plan.credits),
        costSourceCurrency: "CREDITS",
      });
    }

    let changed = 0;
    let missing = 0;
    let propagated = 0;
    const balance = balanceView;
    await connection.query("BEGIN");
    try {
      changed = await upsertProviderVariants(connection, provider, upserts);
      if (upserts.length > 0) {
        missing = await markMissingVariants(
          connection,
          provider,
          upserts.map((u) => u.externalPriceId),
        );
      }
      propagated = await propagateCostsToProductVariants(connection, provider);

      const threshold =
        account.lowBalanceThreshold === null ? null : Number(account.lowBalanceThreshold);
      const low = balance !== null && threshold !== null && balance < threshold;
      await saveProviderBalance(connection, {
        provider,
        balance,
        checkedAt: startedAt,
        low,
        alertedAt: low ? startedAt : null,
      });
      if (low) {
        const already = await hasRecentProviderAudit(connection, {
          action: "provider.balance.low",
          entityType: "provider",
          entityId: provider,
          withinMinutes: Math.max(1, account.syncIntervalMinutes),
        });
        if (!already) {
          await insertProviderAudit(connection, {
            action: "provider.balance.low",
            entityType: "provider",
            entityId: provider,
            after: { balance, threshold },
          });
        }
      }

      const creditsError = creditsCall.ok ? null : `GET /credits ${creditsCall.kind}`;
      await finishSyncRun(connection, {
        id: runId,
        status: "ok",
        itemsSeen: plans.length,
        itemsChanged: changed,
        balance: balance === null ? null : String(balance),
        error: creditsError,
        finishedAt: now(),
      });
      await connection.query("COMMIT");
    } catch (error) {
      await connection.query("ROLLBACK").catch(() => undefined);
      throw error;
    }

    return {
      ...base,
      status: "ok",
      itemsSeen: plans.length,
      itemsChanged: changed,
      missing,
      propagated,
      skippedPlans,
      balance,
      error: creditsCall.ok ? null : `GET /credits ${creditsCall.kind}`,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "sync falló";
    const client = connection as unknown as Queryable;
    if (runId) {
      await finishSyncRun(client, {
        id: runId,
        status: "failed",
        error: message,
        finishedAt: now(),
      }).catch(() => undefined);
      await insertProviderAudit(client, {
        action: "provider.sync.failed",
        entityType: "provider",
        entityId: provider,
        after: { error: message, correlationId: deps.correlationId },
      }).catch(() => undefined);
    }
    return { ...base, status: "failed", error: message };
  } finally {
    if (locked) {
      await connection
        .query(`SELECT pg_advisory_unlock(hashtext($1))`, [`${provider}:sync`])
        .catch(() => undefined);
    }
    connection.release();
  }
}

/** Error interno con la clase de fallo del proveedor (nunca se expone al cliente). */
class SyncFailure extends Error {
  readonly kind: string;
  constructor(message: string, kind: string) {
    super(message);
    this.kind = kind;
  }
}
