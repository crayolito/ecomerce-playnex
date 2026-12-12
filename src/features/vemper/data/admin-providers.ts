import type { Queryable } from "../../entrega";
import { upsertProviderAccount } from "./provider-accounts";

/** Lecturas de la pantalla `/admin/proveedores` (specs/vemper, U4.10). */
export type AdminProviderAccount = {
  provider: string;
  displayName: string;
  enabled: boolean;
  costCurrency: string;
  creditsUsdRate: string | null;
  balanceAmount: string | null;
  lowBalanceThreshold: string | null;
  balanceCheckedAt: string | null;
  lowBalanceAlertedAt: string | null;
  lastOkSyncAt: string | null;
  runningSync: boolean;
  /** Calculado en SQL: `last_ok_sync_at` fuera de `intervalo × stale_after`. */
  stale: boolean;
  syncIntervalMinutes: number;
  staleAfterIntervals: number;
  hasWebhooks: boolean;
  idempotencyWindowSeconds: number | null;
  variantsTotal: number;
  variantsMissing: number;
  variantsLinked: number;
};

export type AdminMirrorVariant = {
  id: string;
  externalPriceId: string;
  externalTitle: string | null;
  cost: string;
  costSourceAmount: string | null;
  costSourceCurrency: string | null;
  isActive: boolean;
  isTrial: boolean;
  missingSince: string | null;
  lastSeenAt: string;
  linkedVariants: number;
  /**
   * Publicación de las variantes vinculadas leída de `v_variant_availability`
   * (E-3). `null` = ninguna variante vinculada (no hay nada que publicar);
   * si la vista y la tarjeta discrepan, gana la vista tal como vino (AC-E3.2).
   */
  visible: boolean | null;
};

export async function loadProviderAccounts(db: Queryable): Promise<AdminProviderAccount[]> {
  const result = await db.query<{
    provider: string;
    display_name: string;
    enabled: boolean;
    cost_currency: string;
    credits_usd_rate: string | null;
    balance_amount: string | null;
    low_balance_threshold: string | null;
    balance_checked_at: string | null;
    low_balance_alerted_at: string | null;
    last_ok_sync_at: string | null;
    running_sync: boolean;
    stale: boolean;
    sync_interval_minutes: number;
    stale_after_intervals: number;
    has_webhooks: boolean;
    idempotency_window_seconds: number | null;
    variants_total: string;
    variants_missing: string;
    variants_linked: string;
  }>(
    `SELECT pa.provider, pa.display_name, pa.enabled, pa.cost_currency, pa.credits_usd_rate,
            pa.balance_amount, pa.low_balance_threshold, pa.balance_checked_at,
            pa.low_balance_alerted_at, pa.sync_interval_minutes, pa.stale_after_intervals,
            pa.has_webhooks, pa.idempotency_window_seconds,
            (SELECT r.finished_at FROM provider_sync_runs r
             WHERE r.provider = pa.provider AND r.status = 'ok'
             ORDER BY r.finished_at DESC NULLS LAST LIMIT 1) AS last_ok_sync_at,
            EXISTS (SELECT 1 FROM provider_sync_runs r
                    WHERE r.provider = pa.provider AND r.status = 'running') AS running_sync,
            COALESCE((
              SELECT r.finished_at < now() - make_interval(
                       mins => pa.sync_interval_minutes * pa.stale_after_intervals)
              FROM provider_sync_runs r
              WHERE r.provider = pa.provider AND r.status = 'ok'
              ORDER BY r.finished_at DESC NULLS LAST LIMIT 1
            ), true) AS stale,
            (SELECT count(*) FROM provider_variants pv WHERE pv.provider = pa.provider) AS variants_total,
            (SELECT count(*) FROM provider_variants pv
             WHERE pv.provider = pa.provider AND pv.missing_since IS NOT NULL) AS variants_missing,
            (SELECT count(*) FROM product_variants v
             JOIN provider_variants pv ON pv.id = v.provider_variant_id
             WHERE pv.provider = pa.provider AND v.deleted_at IS NULL) AS variants_linked
     FROM provider_accounts pa
     ORDER BY pa.display_name`,
  );
  return result.rows.map((row) => ({
    provider: row.provider,
    displayName: row.display_name,
    enabled: row.enabled,
    costCurrency: row.cost_currency,
    creditsUsdRate: row.credits_usd_rate,
    balanceAmount: row.balance_amount,
    lowBalanceThreshold: row.low_balance_threshold,
    balanceCheckedAt: row.balance_checked_at,
    lowBalanceAlertedAt: row.low_balance_alerted_at,
    lastOkSyncAt: row.last_ok_sync_at,
    runningSync: row.running_sync,
    stale: row.stale,
    syncIntervalMinutes: row.sync_interval_minutes,
    staleAfterIntervals: row.stale_after_intervals,
    hasWebhooks: row.has_webhooks,
    idempotencyWindowSeconds: row.idempotency_window_seconds,
    variantsTotal: Number(row.variants_total),
    variantsMissing: Number(row.variants_missing),
    variantsLinked: Number(row.variants_linked),
  }));
}

export async function loadMirrorVariants(
  db: Queryable,
  provider: string,
  limit = 50,
): Promise<AdminMirrorVariant[]> {
  const result = await db.query<{
    id: string;
    external_price_id: string;
    external_title: string | null;
    cost: string;
    cost_source_amount: string | null;
    cost_source_currency: string | null;
    is_active: boolean;
    is_trial: boolean;
    missing_since: string | null;
    last_seen_at: string;
    linked_variants: string;
    linked_total: string;
    linked_visible: string;
  }>(
    `SELECT pv.id, pv.external_price_id, pv.external_title, pv.cost,
            pv.cost_source_amount, pv.cost_source_currency, pv.is_active,
            COALESCE(pv.additional_fields->>'is_trial', 'false') = 'true' AS is_trial,
            pv.missing_since, pv.last_seen_at,
            (SELECT count(*) FROM product_variants v
             WHERE v.provider_variant_id = pv.id AND v.deleted_at IS NULL) AS linked_variants,
            -- E-3: la vista decide la publicación; acá solo se agrega por espejo.
            (SELECT count(*) FROM product_variants v
             WHERE v.provider_variant_id = pv.id AND v.deleted_at IS NULL) AS linked_total,
            (SELECT count(*) FROM product_variants v
             JOIN v_variant_availability va ON va.variant_id = v.id
             WHERE v.provider_variant_id = pv.id AND v.deleted_at IS NULL
               AND va.is_available) AS linked_visible
     FROM provider_variants pv
     WHERE pv.provider = $1
     ORDER BY pv.missing_since NULLS FIRST, pv.external_title NULLS LAST, pv.external_price_id
     LIMIT $2`,
    [provider, Math.min(200, Math.max(1, limit))],
  );
  return result.rows.map((row) => ({
    id: row.id,
    externalPriceId: row.external_price_id,
    externalTitle: row.external_title,
    cost: row.cost,
    costSourceAmount: row.cost_source_amount,
    costSourceCurrency: row.cost_source_currency,
    isActive: row.is_active,
    isTrial: row.is_trial,
    missingSince: row.missing_since,
    lastSeenAt: row.last_seen_at,
    linkedVariants: Number(row.linked_variants),
    visible:
      Number(row.linked_total) === 0 ? null : Number(row.linked_visible) > 0,
  }));
}

export type ProviderRegistrationInput = {
  provider: string;
  displayName: string;
  costCurrency: "USD" | "CREDITS";
  creditsUsdRate: string | null;
  hasWebhooks: boolean;
  idempotencyWindowSeconds: number | null;
  syncIntervalMinutes: number;
};

/** Alta idempotente (C2): delega en la única fuente de verdad del registro. */
export async function upsertProviderAccountRow(
  db: Queryable,
  input: ProviderRegistrationInput,
): Promise<{ provider: string; displayName: string; costCurrency: string; enabled: boolean }> {
  const account = await upsertProviderAccount(db, input);
  return {
    provider: account.provider,
    displayName: account.displayName,
    costCurrency: account.costCurrency,
    enabled: account.enabled,
  };
}

export type ProviderSettingsPatch = {
  provider: string;
  enabled?: boolean;
  /** `undefined` = no tocar; `null` = borrar umbral. */
  lowBalanceThreshold?: string | null;
  /** 30–480 min (lo garantiza el CHECK de la columna y el schema). */
  syncIntervalMinutes?: number;
  /** Sólo cuentas `CREDITS`; `null` nunca se acepta (la cuenta lo exige). */
  creditsUsdRate?: string | null;
};

type SettingsRow = {
  enabled: boolean;
  low_balance_threshold: string | null;
  sync_interval_minutes: number;
  credits_usd_rate: string | null;
};

/** Escritura con allowlist: `enabled`, umbral, intervalo y tasa de créditos. */
export async function updateProviderSettings(
  db: Queryable,
  patch: ProviderSettingsPatch,
): Promise<{ before: unknown; after: unknown } | null> {
  const sets: string[] = ["updated_at = now()"];
  const values: unknown[] = [patch.provider];
  if (patch.enabled !== undefined) {
    values.push(patch.enabled);
    sets.push(`enabled = $${values.length}`);
  }
  if (patch.lowBalanceThreshold !== undefined) {
    values.push(patch.lowBalanceThreshold);
    sets.push(`low_balance_threshold = $${values.length}::numeric`);
  }
  if (patch.syncIntervalMinutes !== undefined) {
    values.push(patch.syncIntervalMinutes);
    sets.push(`sync_interval_minutes = $${values.length}`);
  }
  if (patch.creditsUsdRate !== undefined) {
    values.push(patch.creditsUsdRate);
    sets.push(`credits_usd_rate = $${values.length}::numeric`);
  }
  const before = await db.query<SettingsRow>(
    `SELECT enabled, low_balance_threshold, sync_interval_minutes, credits_usd_rate
       FROM provider_accounts WHERE provider = $1`,
    [patch.provider],
  );
  if (before.rows.length === 0) return null;
  const result = await db.query<SettingsRow>(
    `UPDATE provider_accounts SET ${sets.join(", ")}
     WHERE provider = $1
     RETURNING enabled, low_balance_threshold, sync_interval_minutes, credits_usd_rate`,
    values,
  );
  const after = result.rows[0];
  const toView = (row: SettingsRow) => ({
    enabled: row.enabled,
    lowBalanceThreshold: row.low_balance_threshold,
    syncIntervalMinutes: row.sync_interval_minutes,
    creditsUsdRate: row.credits_usd_rate,
  });
  return { before: toView(before.rows[0]), after: toView(after) };
}
