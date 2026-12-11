import { z } from "zod";
import { BusinessError } from "../../../lib/errors/problem";
import { PROVIDER_ACCOUNT_NOT_FOUND } from "../../../lib/errors/codes";
import {
  runAdminMutation,
  runAdminRead,
  type ActionResult,
  type AdminDeps,
} from "../../admin/data/admin-mutation";
import {
  loadMirrorVariants,
  loadProviderAccounts,
  updateProviderSettings,
  type AdminMirrorVariant,
  type AdminProviderAccount,
} from "../data/admin-providers";
import { listRecentSyncRuns, type ProviderSyncRun } from "../data/provider-sync-runs";

/**
 * Superficie `/admin/proveedores` (U4.10): datos reales de `provider_accounts`,
 * `provider_sync_runs` y `provider_variants`. Authz y auditoría las aporta el
 * orquestador admin; acá sólo hay allowlist de campos y lecturas.
 */
export type AdminProvidersView = {
  accounts: AdminProviderAccount[];
  runs: Record<string, ProviderSyncRun[]>;
  variants: Record<string, AdminMirrorVariant[]>;
  asOf: string;
};

const providerId = z.string().regex(/^[a-z][a-z0-9_]{1,31}$/, "proveedor inválido");
/** `numeric(14,4)` serializado; el rango real lo decide el CHECK de la columna. */
const threshold = z.string().trim().regex(/^\d{1,10}(\.\d{1,4})?$/, "umbral inválido");

export const providerSettingsSchema = z
  .strictObject({
    provider: providerId,
    enabled: z.boolean().optional(),
    lowBalanceThreshold: threshold.nullable().optional(),
  })
  .refine((value) => value.enabled !== undefined || value.lowBalanceThreshold !== undefined, {
    message: "sin campos para actualizar",
    path: ["enabled"],
  });

export async function getAdminProviders(deps: AdminDeps): Promise<ActionResult<AdminProvidersView>> {
  return runAdminRead(deps, "providers.read", async (db) => {
    const accounts = await loadProviderAccounts(db);
    const runs: Record<string, ProviderSyncRun[]> = {};
    const variants: Record<string, AdminMirrorVariant[]> = {};
    for (const account of accounts) {
      runs[account.provider] = await listRecentSyncRuns(db, account.provider, 5);
      variants[account.provider] = await loadMirrorVariants(db, account.provider, 50);
    }
    return { accounts, runs, variants, asOf: new Date().toISOString() };
  });
}

export async function updateProviderAccount(
  deps: AdminDeps,
  raw: unknown,
): Promise<ActionResult<{ provider: string; enabled: boolean; lowBalanceThreshold: string | null }>> {
  return runAdminMutation(deps, raw, {
    action: "provider.settings.update",
    entityType: "provider",
    invalidate: null,
    schema: providerSettingsSchema,
    mutate: async (client, input) => {
      const outcome = await updateProviderSettings(client, {
        provider: input.provider,
        enabled: input.enabled,
        lowBalanceThreshold: input.lowBalanceThreshold,
      });
      // Proveedor inexistente: error de negocio (404), no un 500 del orquestador.
      if (!outcome) throw new BusinessError(PROVIDER_ACCOUNT_NOT_FOUND);
      const after = outcome.after as { enabled: boolean; lowBalanceThreshold: string | null };
      return {
        entityId: input.provider,
        before: outcome.before,
        after,
        data: {
          provider: input.provider,
          enabled: after.enabled,
          lowBalanceThreshold: after.lowBalanceThreshold,
        },
      };
    },
  });
}
