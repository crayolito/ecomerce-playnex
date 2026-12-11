import type { PoolClient } from "pg";
import type { Queryable } from "../../entrega/data/db";
import type { ZonaMovieClient } from "../ports/zonamovie-client";
import type { VemperClient } from "../ports/vemper-client";
import { normalizeCreditsBalance, normalizePlans, asRecord } from "../domain/zonamovie-shape";
import {
  normalizeVemperBalance,
  normalizeVemperProductsPage,
  type NormalizedVemperProduct,
} from "../domain/vemper-shape";
import { creditsToUsd } from "../domain/credit-cost";
import { finishSyncRun, startSyncRun } from "../data/provider-sync-runs";
import {
  markMissingVariants,
  propagateCostsToProductVariants,
  upsertProviderVariants,
  type ProviderVariantUpsert,
} from "../data/provider-variants";
import { getProviderAccount, saveProviderBalance, type ProviderAccount } from "../data/provider-accounts";
import { hasRecentProviderAudit, insertProviderAudit } from "../data/audit";

/** Conexión dedicada: el advisory lock vive en la sesión, no en el pool. */
export type SyncDeps = {
  pool: { connect(): Promise<PoolClient> };
  client: Pick<ZonaMovieClient, "plans" | "credits"> | Pick<VemperClient, "listProducts" | "getBalance">;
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
  /** Ítems descartados por costo no derivable (INV-6: si no hay costo, no se publica). */
  skippedPlans: number;
  balance: number | null;
  error: string | null;
};

/** Tope anti-bucle de la paginación de `/products` (50 × 100 = 5000 ítems). */
const VEMPER_MAX_PAGES = 50;
const VEMPER_PAGE_SIZE = 100;

/**
 * Sync del catálogo + saldo por proveedor (Z2 / U3, AC-V2 … AC-V4, AC-V26, AC-V28).
 * - Un solo sync por proveedor a la vez (advisory lock compartido con el tick).
 * - `INV-8`: escribe SÓLO el espejo (`provider_variants`) y el costo de variantes
 *   vinculadas; nunca habilita ni publica nada.
 * - Catálogo caído = sync fallido sin escribir (el espejo queda como estaba).
 * - Saldo caído = sync ok con saldo `null`: desconocido ≠ cero.
 * - La moneda del costo decide la rama: `CREDITS` (ZonaMovie) o `USD` (Vemper).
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
  try {
    const lock = await connection.query<{ locked: boolean }>(
      `SELECT pg_try_advisory_lock(hashtext($1)) AS locked`,
      [`${provider}:sync`],
    );
    locked = lock.rows[0]?.locked === true;
    if (!locked) return { ...base, reason: "in_progress" };

    const account = await getProviderAccount(connection, provider);
    if (!account) return { ...base, reason: "not_configured" };

    if (account.costCurrency === "CREDITS") {
      return await runCreditsSync(deps, connection, provider, account, now, base);
    }
    return await runUsdSync(deps, connection, provider, account, now, base);
  } catch (error) {
    const message = error instanceof Error ? error.message : "sync falló";
    const client = connection as unknown as Queryable;
    await insertProviderAudit(client, {
      action: "provider.sync.failed",
      entityType: "provider",
      entityId: provider,
      after: { error: message, correlationId: deps.correlationId },
    }).catch(() => undefined);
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

/** Rama ZonaMovie: planes en créditos derivados a USD con la tasa de la cuenta. */
async function runCreditsSync(
  deps: SyncDeps,
  connection: PoolClient,
  provider: string,
  account: ProviderAccount,
  now: () => Date,
  base: SyncResult,
): Promise<SyncResult> {
  const client = deps.client as Pick<ZonaMovieClient, "plans" | "credits">;
  const rate = account.creditsUsdRate === null ? null : Number(account.creditsUsdRate);
  if (rate === null || !Number.isFinite(rate)) {
    return { ...base, status: "failed", error: "cuenta CREDITS sin credits_usd_rate" };
  }

  const runId = await startSyncRun(connection, provider);
  const startedAt = now();
  try {
    const plansCall = await client.plans();
    if (!plansCall.ok) {
      throw new SyncFailure(`GET /plans ${plansCall.kind}`, plansCall.kind);
    }
    const plans = normalizePlans(plansCall.body);

    // El saldo no bloquea el catálogo: si falla, se persiste `null` (desconocido).
    const creditsCall = await client.credits();
    const balance = creditsCall.ok ? normalizeCreditsBalance(creditsCall.body) : null;

    const upserts: ProviderVariantUpsert[] = [];
    let skippedPlans = 0;
    for (const plan of plans) {
      const cost = creditsToUsd(plan.credits, rate);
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

    const outcome = await commitMirror(connection, {
      provider,
      account,
      upserts,
      balance,
      checkedAt: startedAt,
      runId,
      itemsSeen: plans.length,
      finishedAt: now(),
      error: creditsCall.ok ? null : `GET /credits ${creditsCall.kind}`,
    });

    return {
      ...base,
      status: "ok",
      itemsSeen: plans.length,
      itemsChanged: outcome.changed,
      missing: outcome.missing,
      propagated: outcome.propagated,
      skippedPlans,
      balance,
      error: creditsCall.ok ? null : `GET /credits ${creditsCall.kind}`,
    };
  } catch (error) {
    await failSyncRun(connection, runId, error, now());
    throw error;
  }
}

/** Rama Vemper: `/balance` + `/products` paginado (§4.1: `page` y `limit` juntos). */
async function runUsdSync(
  deps: SyncDeps,
  connection: PoolClient,
  provider: string,
  account: ProviderAccount,
  now: () => Date,
  base: SyncResult,
): Promise<SyncResult> {
  const client = deps.client as Pick<VemperClient, "listProducts" | "getBalance">;

  const runId = await startSyncRun(connection, provider);
  const startedAt = now();
  try {
    // 3.3 — lecturas HTTP fuera de TX; el espejo se escribe en una TX corta.
    const balanceCall = await client.getBalance();
    const balance = balanceCall.ok ? normalizeVemperBalance(balanceCall.body).balance : null;
    const balanceError = balanceCall.ok ? null : `GET /balance ${balanceCall.kind}`;

    const fetched = await fetchAllVemperProducts(client);
    if (fetched.pagesVisited < (fetched.totalPagesSeen ?? 1)) {
      throw new SyncFailure("GET /products paginación incompleta", "transient");
    }
    const products = fetched.products;

    const upserts: ProviderVariantUpsert[] = [];
    let skippedPrices = 0;
    for (const product of products) {
      for (const price of product.prices) {
        if (price.cost === null) {
          skippedPrices += 1;
          continue;
        }
        upserts.push({
          externalPriceId: price.externalPriceId,
          externalProductId: product.externalProductId,
          externalTitle: product.title,
          externalName: price.name,
          cost: String(price.cost),
          // §4.3: `stock: null` = ilimitado; `0` = sin stock (se marca inactivo).
          stock: price.stock,
          isActive: price.stock === null || price.stock > 0,
          additionalFields: product.additionalFieldsRequired,
          raw: {
            product: product.raw,
            price: { id: price.externalPriceId, name: price.name, price: price.cost, stock: price.stock },
          },
          costSourceAmount: String(price.cost),
          costSourceCurrency: "USD",
        });
      }
    }

    const outcome = await commitMirror(connection, {
      provider,
      account,
      upserts,
      balance,
      checkedAt: startedAt,
      runId,
      itemsSeen: upserts.length + skippedPrices,
      finishedAt: now(),
      error: balanceError,
    });

    return {
      ...base,
      status: "ok",
      itemsSeen: upserts.length + skippedPrices,
      itemsChanged: outcome.changed,
      missing: outcome.missing,
      propagated: outcome.propagated,
      skippedPlans: skippedPrices,
      balance,
      error: balanceError,
    };
  } catch (error) {
    await failSyncRun(connection, runId, error, now());
    throw error;
  }
}

type MirrorCommitInput = {
  provider: string;
  account: ProviderAccount;
  upserts: ProviderVariantUpsert[];
  balance: number | null;
  checkedAt: Date;
  runId: string;
  itemsSeen: number;
  finishedAt: Date;
  error: string | null;
};

/**
 * TX corta: espejo + `missing_since` + propagación de costo + saldo con alerta
 * deduplicada + cierre de la corrida. Todo o nada: el espejo queda como estaba.
 */
async function commitMirror(
  connection: PoolClient,
  input: MirrorCommitInput,
): Promise<{ changed: number; missing: number; propagated: number }> {
  await connection.query("BEGIN");
  try {
    const changed = await upsertProviderVariants(connection, input.provider, input.upserts);
    let missing = 0;
    if (input.upserts.length > 0) {
      missing = await markMissingVariants(
        connection,
        input.provider,
        input.upserts.map((u) => u.externalPriceId),
      );
    }
    const propagated = await propagateCostsToProductVariants(connection, input.provider);

    await writeBalanceWithAlert(connection, input.provider, input.account, input.balance, input.checkedAt);

    await finishSyncRun(connection, {
      id: input.runId,
      status: "ok",
      itemsSeen: input.itemsSeen,
      itemsChanged: changed,
      balance: input.balance === null ? null : String(input.balance),
      error: input.error,
      finishedAt: input.finishedAt,
    });
    await connection.query("COMMIT");
    return { changed, missing, propagated };
  } catch (error) {
    await connection.query("ROLLBACK").catch(() => undefined);
    throw error;
  }
}

/**
 * Transición de saldo **por proveedor** (3.7): se persiste siempre (null =
 * desconocido) y la alerta `provider.balance.low` se deduplica contra
 * `low_balance_alerted_at` dentro de la ventana de sync.
 */
async function writeBalanceWithAlert(
  connection: PoolClient,
  provider: string,
  account: ProviderAccount,
  balance: number | null,
  checkedAt: Date,
): Promise<void> {
  const threshold =
    account.lowBalanceThreshold === null ? null : Number(account.lowBalanceThreshold);
  const low = balance !== null && threshold !== null && balance < threshold;
  await saveProviderBalance(connection, {
    provider,
    balance,
    checkedAt,
    low,
    alertedAt: low ? checkedAt : null,
  });
  if (!low) return;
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

/** Todas las páginas de `/products` (§4.1). Una página fallida aborta el sync. */
async function fetchAllVemperProducts(
  client: Pick<VemperClient, "listProducts">,
): Promise<{ products: NormalizedVemperProduct[]; pagesVisited: number; totalPagesSeen: number | null }> {
  const products: NormalizedVemperProduct[] = [];
  let totalPages: number | null = null;
  let visited = 0;
  for (let page = 1; page <= VEMPER_MAX_PAGES; page += 1) {
    const call = await client.listProducts({ page, limit: VEMPER_PAGE_SIZE });
    if (!call.ok) throw new SyncFailure(`GET /products ${call.kind}`, call.kind);
    const normalized = normalizeVemperProductsPage(call.body);
    products.push(...normalized.products);
    visited = page;
    if (page === 1) totalPages = normalized.totalPages ?? 1;
    if (totalPages !== null && page >= totalPages) break;
    if (normalized.products.length === 0) break;
  }
  return { products, pagesVisited: visited, totalPagesSeen: totalPages };
}

/** Marca la corrida como fallada con el error redactado y audita el fallo. */
async function failSyncRun(
  connection: PoolClient,
  runId: string,
  error: unknown,
  finishedAt: Date,
): Promise<void> {
  const message = error instanceof Error ? error.message : "sync falló";
  await finishSyncRun(connection as unknown as Queryable, {
    id: runId,
    status: "failed",
    error: message,
    finishedAt,
  }).catch(() => undefined);
}

/** Error interno con la clase de fallo del proveedor (nunca se expone al cliente). */
class SyncFailure extends Error {
  readonly kind: string;
  constructor(message: string, kind: string) {
    super(message);
    this.kind = kind;
  }
}
