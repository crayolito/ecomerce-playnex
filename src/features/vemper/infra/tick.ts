import "server-only";
import type { Pool } from "pg";
import type { ZonaMovieClient } from "../ports/zonamovie-client";
import { createZonaMovieClient } from "../adapters/zonamovie/http-zonamovie-client";
import { providerRequestLogger } from "../data/provider-requests";
import {
  retryPendingOrders,
  RETRY_BATCH_LIMIT,
  type RetryBatchResult,
} from "../application/retry-pending-orders";

/**
 * Tick del proveedor sin webhooks (Z4). Lock por proveedor en la sesión y lote
 * acotado; el trabajo pesado (HTTP) ocurre sin TX abierta.
 */
export const PROVIDER_TICK_BATCH = RETRY_BATCH_LIMIT;

export type ProviderTickResult = {
  provider: string;
  locked: boolean;
  retry: RetryBatchResult | null;
  /** Filas de `provider_requests` viejas purgadas (retención 90 días, §11). */
  purged: number;
};

export type ProviderTickDeps = {
  db: Pool;
  provider?: string;
  limit?: number;
  client?: Pick<ZonaMovieClient, "lines" | "line" | "createLine">;
  now?: () => number;
  correlationId: string;
};

export async function runProviderTick(deps: ProviderTickDeps): Promise<ProviderTickResult> {
  const provider = deps.provider ?? "zonamovie";
  const connection = await deps.db.connect();
  let locked = false;
  try {
    const lock = await connection.query<{ got: boolean }>(
      `SELECT pg_try_advisory_lock(hashtext($1)) AS got`,
      [`${provider}:tick`],
    );
    locked = lock.rows[0]?.got === true;
    if (!locked) return { provider, locked: false, retry: null, purged: 0 };

    const client =
      deps.client ??
      createZonaMovieClient({
        context: { correlationId: deps.correlationId },
        onAttempt: providerRequestLogger(deps.db),
      });

    const retry = await retryPendingOrders({
      db: deps.db,
      pool: deps.db,
      client,
      provider,
      now: deps.now,
      correlationId: deps.correlationId,
      limit: deps.limit ?? PROVIDER_TICK_BATCH,
    });

    const purge = await deps.db.query<{ purged: number }>(
      `SELECT purge_provider_requests(5000) AS purged`,
    );
    return { provider, locked: true, retry, purged: purge.rows[0]?.purged ?? 0 };
  } finally {
    if (locked) {
      await connection
        .query(`SELECT pg_advisory_unlock(hashtext($1))`, [`${provider}:tick`])
        .catch(() => undefined);
    }
    connection.release();
  }
}
