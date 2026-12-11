import type { Queryable } from "../../entrega/data/db";

/**
 * Una fila por proveedor (spec §3.1). Saldo, umbral y capacidades viven acá:
 * ninguna decisión de disponibilidad lee `store_settings`.
 */
export type ProviderAccount = {
  provider: string;
  displayName: string;
  enabled: boolean;
  costCurrency: "USD" | "CREDITS";
  creditsUsdRate: string | null;
  balanceAmount: string | null;
  lowBalanceThreshold: string | null;
  balanceCheckedAt: string | null;
  lowBalanceAlertedAt: string | null;
  syncIntervalMinutes: number;
  staleAfterIntervals: number;
  hasWebhooks: boolean;
  idempotencyWindowSeconds: number | null;
  /** Resiliencia (0015): breaker persistido por proveedor + ritmo. */
  breakerFailureThreshold: number;
  breakerConsecutiveFailures: number;
  breakerOpenedAt: string | null;
  breakerProbeAt: string | null;
  breakerProbeOkAt: string | null;
  maxOrdersPerMinute: number | null;
  maxOrderAgeMinutes: number;
  updatedAt: string;
};

type Row = {
  provider: string;
  display_name: string;
  enabled: boolean;
  cost_currency: "USD" | "CREDITS";
  credits_usd_rate: string | null;
  balance_amount: string | null;
  low_balance_threshold: string | null;
  balance_checked_at: string | null;
  low_balance_alerted_at: string | null;
  sync_interval_minutes: number;
  stale_after_intervals: number;
  has_webhooks: boolean;
  idempotency_window_seconds: number | null;
  breaker_failure_threshold: number;
  breaker_consecutive_failures: number;
  breaker_opened_at: string | null;
  breaker_probe_at: string | null;
  breaker_probe_ok_at: string | null;
  max_orders_per_minute: number | null;
  max_order_age_minutes: number;
  updated_at: string;
};

const SELECT = `SELECT provider, display_name, enabled, cost_currency, credits_usd_rate,
       balance_amount, low_balance_threshold, balance_checked_at, low_balance_alerted_at,
       sync_interval_minutes, stale_after_intervals, has_webhooks,
       idempotency_window_seconds,
       breaker_failure_threshold, breaker_consecutive_failures, breaker_opened_at,
       breaker_probe_at, breaker_probe_ok_at, max_orders_per_minute, max_order_age_minutes,
       updated_at
FROM provider_accounts`;

function toAccount(row: Row): ProviderAccount {
  return {
    provider: row.provider,
    displayName: row.display_name,
    enabled: row.enabled,
    costCurrency: row.cost_currency,
    creditsUsdRate: row.credits_usd_rate,
    balanceAmount: row.balance_amount,
    lowBalanceThreshold: row.low_balance_threshold,
    balanceCheckedAt: row.balance_checked_at,
    lowBalanceAlertedAt: row.low_balance_alerted_at,
    syncIntervalMinutes: row.sync_interval_minutes,
    staleAfterIntervals: row.stale_after_intervals,
    hasWebhooks: row.has_webhooks,
    idempotencyWindowSeconds: row.idempotency_window_seconds,
    breakerFailureThreshold: row.breaker_failure_threshold,
    breakerConsecutiveFailures: row.breaker_consecutive_failures,
    breakerOpenedAt: row.breaker_opened_at,
    breakerProbeAt: row.breaker_probe_at,
    breakerProbeOkAt: row.breaker_probe_ok_at,
    maxOrdersPerMinute: row.max_orders_per_minute,
    maxOrderAgeMinutes: row.max_order_age_minutes,
    updatedAt: row.updated_at,
  };
}

export async function getProviderAccount(
  db: Queryable,
  provider: string,
): Promise<ProviderAccount | null> {
  const result = await db.query<Row>(`${SELECT} WHERE provider = $1`, [provider]);
  const row = result.rows[0];
  return row ? toAccount(row) : null;
}

export async function listProviderAccounts(db: Queryable): Promise<ProviderAccount[]> {
  const result = await db.query<Row>(`${SELECT} ORDER BY display_name`);
  return result.rows.map(toAccount);
}

/** El saldo se escribe SIEMPRE (aunque sea NULL = desconocido); la alerta va por transición. */
export async function saveProviderBalance(
  db: Queryable,
  input: { provider: string; balance: number | null; checkedAt: Date; low: boolean; alertedAt: Date | null },
): Promise<void> {
  await db.query(
    `UPDATE provider_accounts
     SET balance_amount = $2,
         balance_checked_at = $3,
         low_balance_alerted_at = CASE
           WHEN $4::boolean AND low_balance_alerted_at IS NULL THEN COALESCE($5, now())
           WHEN NOT $4::boolean THEN NULL
           ELSE low_balance_alerted_at
         END,
         updated_at = now()
     WHERE provider = $1`,
    [input.provider, input.balance, input.checkedAt, input.low, input.alertedAt],
  );
}

/** Habilita/deshabilita un proveedor (AC-V46: sin permiso de credenciales queda oculto). */
export async function setProviderEnabled(
  db: Queryable,
  provider: string,
  enabled: boolean,
): Promise<boolean> {
  const result = await db.query(
    `UPDATE provider_accounts SET enabled = $2, updated_at = now() WHERE provider = $1`,
    [provider, enabled],
  );
  return (result.rowCount ?? 0) > 0;
}

/**
 * ALTA (registro) de un proveedor en `provider_accounts` (AC-V32). La pantalla
 * admin es dirigida por registro: sólo operan los proveedores con fila acá.
 * Idempotente por `provider`; nace `enabled=false` y sin saldo (fail-closed).
 * El saldo lo escribe el sync: este alta nunca pisa `balance_amount`.
 */
export async function upsertProviderAccount(
  db: Queryable,
  input: {
    provider: string;
    displayName: string;
    costCurrency: "USD" | "CREDITS";
    creditsUsdRate?: string | null;
    hasWebhooks?: boolean;
    idempotencyWindowSeconds?: number | null;
    syncIntervalMinutes?: number;
  },
): Promise<ProviderAccount> {
  if (!/^[a-z][a-z0-9_]{1,31}$/.test(input.provider)) {
    throw new Error("provider inválido (^[a-z][a-z0-9_]{1,31}$)");
  }
  if (input.costCurrency === "CREDITS" && (input.creditsUsdRate ?? null) === null) {
    throw new Error("cost_currency=CREDITS exige credits_usd_rate (ck_provider_accounts_rate)");
  }
  const result = await db.query<Row>(
    `INSERT INTO provider_accounts
       (provider, display_name, enabled, cost_currency, credits_usd_rate,
        has_webhooks, idempotency_window_seconds, sync_interval_minutes)
     VALUES ($1, $2, false, $3, $4, $5, $6, $7)
     ON CONFLICT (provider) DO UPDATE SET
       display_name = EXCLUDED.display_name,
       cost_currency = EXCLUDED.cost_currency,
       credits_usd_rate = COALESCE(EXCLUDED.credits_usd_rate, provider_accounts.credits_usd_rate),
       has_webhooks = EXCLUDED.has_webhooks,
       idempotency_window_seconds = COALESCE(EXCLUDED.idempotency_window_seconds, provider_accounts.idempotency_window_seconds),
       sync_interval_minutes = EXCLUDED.sync_interval_minutes,
       updated_at = now()
     RETURNING provider, display_name, enabled, cost_currency, credits_usd_rate,
       balance_amount, low_balance_threshold, balance_checked_at, low_balance_alerted_at,
       sync_interval_minutes, stale_after_intervals, has_webhooks,
       idempotency_window_seconds, updated_at`,
    [
      input.provider,
      input.displayName,
      input.costCurrency,
      input.creditsUsdRate ?? null,
      input.hasWebhooks ?? false,
      input.idempotencyWindowSeconds ?? null,
      input.syncIntervalMinutes ?? 15,
    ],
  );
  const row = result.rows[0];
  if (!row) throw new Error("provider_accounts upsert sin fila de retorno");
  return toAccount(row);
}

/**
 * Estado persistido del circuit breaker (migración 0015). Un solo UPDATE por
 * evento: el fallo consecutivo cuenta en la MISMA fila que decide el tick, así
 * que no hay carrera entre workers (además el tick es single-flight por lock).
 * Patch con allowlist; `nextProbeAt` NULL = sin sonda agendada.
 */
export type BreakerPatch = {
  consecutiveFailures: number;
  openedAt?: string | null;
  probeAt?: string | null;
  probeOkAt?: string | null;
};

export async function saveBreakerState(
  db: Queryable,
  provider: string,
  patch: BreakerPatch,
): Promise<void> {
  await db.query(
    `UPDATE provider_accounts
     SET breaker_consecutive_failures = $2,
         breaker_opened_at = CASE
           WHEN $2::int = 0 THEN NULL
           WHEN $3::timestamptz IS NOT NULL THEN $3::timestamptz
           ELSE breaker_opened_at
         END,
         breaker_probe_at = $4::timestamptz,
         breaker_probe_ok_at = $5::timestamptz,
         updated_at = now()
     WHERE provider = $1`,
    [
      provider,
      Math.max(0, Math.trunc(patch.consecutiveFailures)),
      patch.openedAt ?? null,
      patch.probeAt ?? null,
      patch.probeOkAt ?? null,
    ],
  );
}
