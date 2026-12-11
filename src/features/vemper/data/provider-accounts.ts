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
  updated_at: string;
};

const SELECT = `SELECT provider, display_name, enabled, cost_currency, credits_usd_rate,
       balance_amount, low_balance_threshold, balance_checked_at, low_balance_alerted_at,
       sync_interval_minutes, stale_after_intervals, has_webhooks,
       idempotency_window_seconds, updated_at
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

/** Habilita/deshabilita un proveedor (AC-V46: sin premiso de credenciales queda oculto). */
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
