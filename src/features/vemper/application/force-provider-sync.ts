import { z } from "zod";
import type { Pool } from "pg";
import { BusinessError } from "../../../lib/errors/problem";
import {
  PROVIDER_ACCOUNT_NOT_FOUND,
  PROVIDER_DISABLED,
  PROVIDER_SYNC_COOLDOWN,
  PROVIDER_SYNC_RATE_LIMITED,
} from "../../../lib/errors/codes";
import { newCorrelationId } from "../../../lib/errors/correlation";
import { runAdminMutation, type ActionResult, type AdminDeps } from "../../admin/data";
import type { MutationOutcome } from "../../admin/data/admin-mutation";
import { createVemperClient } from "../adapters/vemper/http-vemper-client";
import { createZonaMovieClient } from "../adapters/zonamovie/http-zonamovie-client";
import { getProviderAccount, type ProviderAccount } from "../data/provider-accounts";
import {
  countForcedSyncsSince,
  lastSyncAttemptAt,
} from "../data/provider-sync-runs";
import { providerRequestLogger } from "../data/provider-requests";
import {
  FORCED_SYNC_COOLDOWN_MS,
  FORCED_SYNC_RATE_LIMIT,
  FORCED_SYNC_RATE_WINDOW_MS,
} from "../domain/sync-schedule";
import { runProviderSync, type SyncResult } from "./sync-catalog";

/**
 * Botón "Sincronizar ahora" (AC-SYNC-3).
 *
 * 1. TX admin corta: authz, proveedor habilitado, cooldown de 5 min por
 *    proveedor y rate limit de 10/h por admin; el audit `provider.sync.forced`
 *    guarda el actor real (sin credenciales).
 * 2. El sync corre **fuera** de la TX (HTTP nunca dentro de una transacción):
 *    el lock por proveedor vive en `runProviderSync`; dos clics concurrentes
 *    terminan en `in_progress`, no en dos requests.
 */

export const forcedSyncSchema = z.strictObject({
  provider: z.string().regex(/^[a-z][a-z0-9_]{1,31}$/, "proveedor inválido"),
});

export type ForcedSyncResult = {
  provider: string;
  sync: SyncResult;
  /** `true` si otro proceso tenía el lock: no se llamó dos veces al proveedor. */
  alreadyRunning: boolean;
};

const providerId = forcedSyncSchema;

export async function forceProviderSync(
  deps: AdminDeps,
  raw: unknown,
): Promise<ActionResult<ForcedSyncResult>> {
  const state: {
    account: ProviderAccount | null;
    requestedBy: string | null;
    requestedAt: Date | null;
  } = { account: null, requestedBy: null, requestedAt: null };

  const reservation = await runAdminMutation<typeof providerId, { requestedAt: string }>(deps, raw, {
    action: "provider.sync.forced",
    entityType: "provider",
    invalidate: null,
    schema: providerId,
    mutate: async (client, input, actor): Promise<MutationOutcome<{ requestedAt: string }>> => {
      const loaded = await getProviderAccount(client, input.provider);
      if (!loaded) throw new BusinessError(PROVIDER_ACCOUNT_NOT_FOUND);
      if (!loaded.enabled) throw new BusinessError(PROVIDER_DISABLED);

      const now = new Date();
      const lastAttempt = await lastSyncAttemptAt(client, input.provider);
      if (lastAttempt !== null && now.getTime() - lastAttempt.getTime() < FORCED_SYNC_COOLDOWN_MS) {
        throw new BusinessError(PROVIDER_SYNC_COOLDOWN);
      }
      const forced = await countForcedSyncsSince(client, {
        requestedBy: actor.userId,
        since: new Date(now.getTime() - FORCED_SYNC_RATE_WINDOW_MS),
      });
      if (forced >= FORCED_SYNC_RATE_LIMIT) {
        throw new BusinessError(PROVIDER_SYNC_RATE_LIMITED);
      }

      state.requestedBy = actor.userId;
      state.requestedAt = now;
      state.account = loaded;
      return {
        entityId: input.provider,
        before: { lastAttemptAt: lastAttempt?.toISOString() ?? null },
        after: { forcedAt: now.toISOString() },
        data: { requestedAt: now.toISOString() },
      };
    },
  });
  if (!reservation.ok) return reservation;
  if (state.account === null) throw new Error("forced sync sin cuenta reservada");
  const account = state.account;

  const correlationId = newCorrelationId();
  const sync = await runProviderSync({
    pool: deps.pool as unknown as Pool,
    client: clientFor(account, deps.pool, correlationId),
    provider: account.provider,
    correlationId,
    forced: true,
    requestedBy: state.requestedBy,
    now: () => new Date(),
  });

  return {
    ok: true,
    data: {
      provider: account.provider,
      sync,
      alreadyRunning: sync.status === "skipped" && sync.reason === "in_progress",
    },
  };
}

/** Cliente del proveedor según la moneda de costo de la cuenta. */
function clientFor(
  account: ProviderAccount,
  pool: AdminDeps["pool"],
  correlationId: string,
) {
  const onAttempt = providerRequestLogger(pool as unknown as Parameters<typeof providerRequestLogger>[0]);
  if (account.costCurrency === "CREDITS") {
    return createZonaMovieClient({ context: { correlationId }, onAttempt });
  }
  return createVemperClient({ context: { correlationId }, onAttempt });
}

/** Referencia explícita al cooldown para que el copy de la UI no lo duplique. */
export const FORCED_SYNC_MESSAGE_MINUTES = FORCED_SYNC_COOLDOWN_MS / 60_000;
