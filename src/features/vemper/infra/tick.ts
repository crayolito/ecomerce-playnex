import "server-only";
import type { Pool } from "pg";
import type { ZonaMovieClient } from "../ports/zonamovie-client";
import { createZonaMovieClient } from "../adapters/zonamovie/http-zonamovie-client";
import { providerRequestLogger } from "../data/provider-requests";
import { getProviderAccount, saveBreakerState } from "../data/provider-accounts";
import { expireAgedIntents } from "../data/provider-orders";
import { insertProviderAudit } from "../data/audit";
import {
  breakerOnFailure,
  breakerOnProbeFailure,
  breakerOnSuccess,
  breakerView,
  effectiveBatch,
} from "../domain/resilience";
import {
  retryPendingOrders,
  RETRY_BATCH_LIMIT,
  type RetryBatchResult,
} from "../application/retry-pending-orders";

/**
 * Tick del proveedor sin webhooks (Z4) con resiliencia del encargo:
 * - lote acotado por `max_orders_per_minute` (ritmo) y presupuesto del tick;
 * - circuit breaker por proveedor: abierto ⇒ cero creaciones, una sonda;
 * - edad máxima: vencidos pasan a `requires_action` y salen del circuito.
 * El trabajo pesado (HTTP) ocurre sin TX abierta; el lock vive en la sesión.
 */
export const PROVIDER_TICK_BATCH = RETRY_BATCH_LIMIT;

export type ProviderTickResult = {
  provider: string;
  locked: boolean;
  retry: RetryBatchResult | null;
  /** Filas de `provider_requests` viejas purgadas (retención 90 días, §11). */
  purged: number;
  /** Órdenes que superaron la edad máxima y pasaron a `requires_action`. */
  expired: number;
  /** Breaker: `closed` | `opened` | `probe_ok` | `probe_failed` | null. */
  breaker: string | null;
};

export type ProviderTickDeps = {
  db: Pool;
  provider?: string;
  limit?: number;
  client?: Pick<ZonaMovieClient, "lines" | "line" | "createLine" | "credits">;
  now?: () => number;
  correlationId: string;
};

export async function runProviderTick(deps: ProviderTickDeps): Promise<ProviderTickResult> {
  const provider = deps.provider ?? "zonamovie";
  const nowMs = deps.now?.() ?? Date.now();
  const now = new Date(nowMs);
  const connection = await deps.db.connect();
  let locked = false;
  try {
    const lock = await connection.query<{ got: boolean }>(
      `SELECT pg_try_advisory_lock(hashtext($1)) AS got`,
      [`${provider}:tick`],
    );
    locked = lock.rows[0]?.got === true;
    if (!locked) {
      return { provider, locked: false, retry: null, purged: 0, expired: 0, breaker: null };
    }

    const account = await getProviderAccount(connection, provider);
    if (!account) {
      return { provider, locked: true, retry: null, purged: 0, expired: 0, breaker: null };
    }

    // Cliente de trabajo único: sirve para el lote y para la sonda del
    // breaker (una petición barata de créditos). La generalización a un
    // cliente por proveedor llega con U5/C4.
    const client =
      deps.client ??
      createZonaMovieClient({
        context: { correlationId: deps.correlationId },
        onAttempt: providerRequestLogger(deps.db),
      });

    // 1) Edad máxima primero: libera del circuito lo que ya no se sondea.
    const expiredIds = await expireAgedIntents(connection, provider, {
      maxAgeMinutes: account.maxOrderAgeMinutes,
      now,
      correlationId: deps.correlationId,
    });

    // 2) Breaker persistido: cierra ⇒ trabajar; abierto ⇒ sólo sonda vencida.
    const breaker = breakerView({
      consecutiveFailures: account.breakerConsecutiveFailures,
      failureThreshold: account.breakerFailureThreshold,
      probeAt: account.breakerProbeAt,
      nowMs,
    });

    if (breaker.state !== "closed") {
      if (!breaker.shouldProbe) {
        return {
          provider,
          locked: true,
          retry: null,
          purged: 0,
          expired: expiredIds.length,
          breaker: "opened",
        };
      }
      const probeOk = await runProbe(client);
      if (probeOk) {
        const okState = breakerOnSuccess();
        await saveBreakerState(connection, provider, {
          consecutiveFailures: okState.consecutiveFailures,
          probeOkAt: now.toISOString(),
          probeAt: null,
        });
        return {
          provider,
          locked: true,
          retry: null,
          purged: 0,
          expired: expiredIds.length,
          breaker: "probe_ok",
        };
      }
      const failed = breakerOnProbeFailure({
        consecutiveFailures: breaker.consecutiveFailures,
        probeCount: 0,
        nowMs,
      });
      await saveBreakerState(connection, provider, {
        consecutiveFailures: failed.consecutiveFailures,
        probeAt: failed.nextProbeAt,
      });
      return {
        provider,
        locked: true,
        retry: null,
        purged: 0,
        expired: expiredIds.length,
        breaker: "probe_failed",
      };
    }

    const batch = effectiveBatch({
      requested: deps.limit ?? PROVIDER_TICK_BATCH,
      maxPerMinute: account.maxOrdersPerMinute,
    });

    let retry: RetryBatchResult;
    try {
      retry = await retryPendingOrders({
        db: deps.db,
        pool: deps.db,
        client,
        provider,
        now: deps.now,
        correlationId: deps.correlationId,
        limit: batch,
      });
    } catch (error) {
      // Fallo del lote completo (BD/caída dura): registra fallo de breaker.
      const state = breakerOnFailure({
        consecutiveFailures: account.breakerConsecutiveFailures,
        failureThreshold: account.breakerFailureThreshold,
        nowMs,
      });
      await saveBreakerState(connection, provider, {
        consecutiveFailures: state.consecutiveFailures,
        openedAt: state.opened ? now.toISOString() : undefined,
        probeAt: state.nextProbeAt ?? undefined,
      });
      if (state.opened && justOpened(account.breakerFailureThreshold, state.consecutiveFailures)) {
        await insertProviderAudit(connection, {
          action: "provider.breaker.opened",
          entityType: "provider",
          entityId: provider,
          after: { consecutiveFailures: state.consecutiveFailures, correlationId: deps.correlationId },
        });
      }
      throw error;
    }

    // 4) El resultado del lote alimenta el breaker: fallos transitorios de red
    //    (unknown) cuentan; éxito de cualquier orden cierra/limpia.
    if (retry.unknown > 0 && retry.created === 0 && retry.reconciled === 0) {
      const state = breakerOnFailure({
        consecutiveFailures: account.breakerConsecutiveFailures,
        failureThreshold: account.breakerFailureThreshold,
        nowMs,
      });
      await saveBreakerState(connection, provider, {
        consecutiveFailures: state.consecutiveFailures,
        openedAt: state.opened ? now.toISOString() : undefined,
        probeAt: state.nextProbeAt ?? undefined,
      });
      if (state.opened && justOpened(account.breakerFailureThreshold, state.consecutiveFailures)) {
        await insertProviderAudit(connection, {
          action: "provider.breaker.opened",
          entityType: "provider",
          entityId: provider,
          after: { consecutiveFailures: state.consecutiveFailures, correlationId: deps.correlationId },
        });
      }
    } else if (retry.created > 0 || retry.reconciled > 0) {
      const okState = breakerOnSuccess();
      await saveBreakerState(connection, provider, {
        consecutiveFailures: okState.consecutiveFailures,
        probeOkAt: now.toISOString(),
        probeAt: null,
      });
    }

    const purge = await deps.db.query<{ purged: number }>(
      `SELECT purge_provider_requests(5000) AS purged`,
    );
    return {
      provider,
      locked: true,
      retry,
      purged: purge.rows[0]?.purged ?? 0,
      expired: expiredIds.length,
      breaker: "closed",
    };
  } finally {
    if (locked) {
      await connection
        .query(`SELECT pg_advisory_unlock(hashtext($1))`, [`${provider}:tick`])
        .catch(() => undefined);
    }
    connection.release();
  }
}

/**
 * Sonda del breaker: UNA petición barata de saldo/créditos con el mismo
 * cliente de trabajo. No crea ni sondea órdenes. Exitosa ⇒ breaker cierra;
 * fallida (timeout/5xx/config) ⇒ el breaker sigue abierto y la sonda
 * reagenda con backoff duplicado.
 */
async function runProbe(
  client: Pick<ZonaMovieClient, "credits">,
): Promise<boolean> {
  const call = await client.credits();
  return call.ok;
}

/** Sólo el tick que alcanza el umbral audita la apertura (sin ruido repetido). */
function justOpened(threshold: number, consecutiveFailures: number): boolean {
  return Math.max(1, Math.trunc(threshold)) === Math.trunc(consecutiveFailures);
}
