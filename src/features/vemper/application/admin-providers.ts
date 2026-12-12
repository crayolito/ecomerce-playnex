import { z } from "zod";
import { BusinessError } from "../../../lib/errors/problem";
import {
  PROVIDER_ACCOUNT_NOT_FOUND,
  VARIANT_POLICY_VIOLATION,
} from "../../../lib/errors/codes";
import {
  runAdminMutation,
  runAdminRead,
  type ActionResult,
  type AdminDeps,
} from "../../admin/data";
import {
  loadMirrorVariants,
  loadProviderAccounts,
  updateProviderSettings,
  upsertProviderAccountRow,
  type AdminMirrorVariant,
  type AdminProviderAccount,
} from "../data/admin-providers";
import { getProviderAccount } from "../data/provider-accounts";
import { listRecentSyncRuns, type ProviderSyncRun } from "../data/provider-sync-runs";
import {
  listRecentProviderRequests,
  type ProviderRequestSummary,
} from "../data/provider-requests";

/**
 * Superficie `/admin/proveedores` (U4.10): datos reales de `provider_accounts`,
 * `provider_sync_runs` y `provider_variants`. Authz y auditoría las aporta el
 * orquestador admin; acá sólo hay allowlist de campos y lecturas.
 */
export type AdminProvidersView = {
  accounts: AdminProviderAccount[];
  runs: Record<string, ProviderSyncRun[]>;
  variants: Record<string, AdminMirrorVariant[]>;
  /** E-1: últimas 20 llamadas HTTP por proveedor, sin cuerpos ni credenciales. */
  requests: Record<string, ProviderRequestSummary[]>;
  asOf: string;
};

const providerId = z.string().regex(/^[a-z][a-z0-9_]{1,31}$/, "proveedor inválido");
/** `numeric(14,4)` serializado; el rango real lo decide el CHECK de la columna. */
const threshold = z.string().trim().regex(/^\d{1,10}(\.\d{1,4})?$/, "umbral inválido");

/** `numeric(14,6)` serializado; obligatoria si `cost_currency='CREDITS'`. */
const creditsRate = z.string().trim().regex(/^\d{1,8}(\.\d{1,6})?$/, "tasa inválida").nullable();
/** Rango del intervalo de sync: 30 min – 8 h (AC-SYNC-1). */
const syncInterval = z.number().int().min(30).max(480);

export const providerSettingsSchema = z
  .strictObject({
    provider: providerId,
    enabled: z.boolean().optional(),
    lowBalanceThreshold: threshold.nullable().optional(),
    syncIntervalMinutes: syncInterval.optional(),
    /** Sólo editable en proveedores `CREDITS` (AC-SALDO-3). */
    creditsUsdRate: creditsRate.optional(),
  })
  .refine(
    (value) =>
      value.enabled !== undefined ||
      value.lowBalanceThreshold !== undefined ||
      value.syncIntervalMinutes !== undefined ||
      value.creditsUsdRate !== undefined,
    { message: "sin campos para actualizar", path: ["enabled"] },
  );

export async function getAdminProviders(deps: AdminDeps): Promise<ActionResult<AdminProvidersView>> {
  return runAdminRead(deps, "providers.read", async (db) => {
    const accounts = await loadProviderAccounts(db);
    const runs: Record<string, ProviderSyncRun[]> = {};
    const variants: Record<string, AdminMirrorVariant[]> = {};
    const requests: Record<string, ProviderRequestSummary[]> = {};
    for (const account of accounts) {
      runs[account.provider] = await listRecentSyncRuns(db, account.provider, 5);
      variants[account.provider] = await loadMirrorVariants(db, account.provider, 50);
      // AC-E1.2: una query acotada por proveedor, no una por request.
      requests[account.provider] = await listRecentProviderRequests(db, account.provider, 20);
    }
    return { accounts, runs, variants, requests, asOf: new Date().toISOString() };
  });
}

/** Ventana de idempotencia del proveedor (segundos); NULL = sin ventana corta. */
const idempotencyWindow = z.number().int().positive().max(86_400).nullable();

export const providerRegistrationSchema = z
  .strictObject({
    provider: providerId,
    displayName: z.string().trim().min(1).max(80),
    costCurrency: z.enum(["USD", "CREDITS"]),
    creditsUsdRate: creditsRate.optional(),
    hasWebhooks: z.boolean().optional(),
    idempotencyWindowSeconds: idempotencyWindow.optional(),
    syncIntervalMinutes: syncInterval.optional(),
  })
  .refine(
    (value) => value.costCurrency !== "CREDITS" || (value.creditsUsdRate ?? null) !== null,
    { message: "CREDITS exige creditsUsdRate", path: ["creditsUsdRate"] },
  );

/**
 * ALTA (registro) de un proveedor: crea la fila en `provider_accounts` que
 * habilita la pantalla y el sync para ese `provider`. Fail-closed: nace
 * `enabled=false`, sin saldo ni umbral; el sync y el admin completan el resto.
 */
export async function registerProvider(
  deps: AdminDeps,
  raw: unknown,
): Promise<ActionResult<{ provider: string; enabled: boolean }>> {
  return runAdminMutation(deps, raw, {
    action: "provider.register",
    entityType: "provider",
    invalidate: null,
    schema: providerRegistrationSchema,
    mutate: async (client, input) => {
      const account = await upsertProviderAccountRow(client, {
        provider: input.provider,
        displayName: input.displayName,
        costCurrency: input.costCurrency,
        creditsUsdRate: input.creditsUsdRate ?? null,
        hasWebhooks: input.hasWebhooks ?? false,
        idempotencyWindowSeconds: input.idempotencyWindowSeconds ?? null,
        syncIntervalMinutes: input.syncIntervalMinutes ?? 30,
      });
      return {
        entityId: input.provider,
        before: null,
        after: { displayName: account.displayName, costCurrency: account.costCurrency },
        data: { provider: account.provider, enabled: account.enabled },
      };
    },
  });
}

export async function updateProviderAccount(
  deps: AdminDeps,
  raw: unknown,
): Promise<
  ActionResult<{
    provider: string;
    enabled: boolean;
    lowBalanceThreshold: string | null;
    syncIntervalMinutes: number;
    creditsUsdRate: string | null;
  }>
> {
  return runAdminMutation(deps, raw, {
    action: "provider.settings.update",
    entityType: "provider",
    invalidate: null,
    schema: providerSettingsSchema,
    mutate: async (client, input) => {
      // La tasa sólo existe en cuentas CREDITS: el servidor decide, no el cliente.
      if (input.creditsUsdRate !== undefined) {
        const account = await getProviderAccount(client, input.provider);
        if (!account) throw new BusinessError(PROVIDER_ACCOUNT_NOT_FOUND);
        if (account.costCurrency !== "CREDITS" || input.creditsUsdRate === null) {
          throw new BusinessError(VARIANT_POLICY_VIOLATION, "tasa sólo aplica a proveedores en créditos");
        }
      }
      const outcome = await updateProviderSettings(client, {
        provider: input.provider,
        enabled: input.enabled,
        lowBalanceThreshold: input.lowBalanceThreshold,
        syncIntervalMinutes: input.syncIntervalMinutes,
        creditsUsdRate: input.creditsUsdRate,
      });
      // Proveedor inexistente: error de negocio (404), no un 500 del orquestador.
      if (!outcome) throw new BusinessError(PROVIDER_ACCOUNT_NOT_FOUND);
      const after = outcome.after as {
        enabled: boolean;
        lowBalanceThreshold: string | null;
        syncIntervalMinutes: number;
        creditsUsdRate: string | null;
      };
      return {
        entityId: input.provider,
        before: outcome.before,
        after,
        data: {
          provider: input.provider,
          enabled: after.enabled,
          lowBalanceThreshold: after.lowBalanceThreshold,
          syncIntervalMinutes: after.syncIntervalMinutes,
          creditsUsdRate: after.creditsUsdRate,
        },
      };
    },
  });
}
