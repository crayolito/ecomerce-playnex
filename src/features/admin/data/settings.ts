import "server-only";
import type { Pool, PoolClient } from "pg";
import { CONFIG_MISSING } from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import type { StoreCurrency } from "../../../lib/currency/store-currency";
import { loadStoreCurrencyConfig } from "../../../lib/currency/store-currency-availability";

/** Valores de `store_settings` que Admin muestra/edita (AC-CFG-1/2) + tasa FX vigente. */
export type ConfigOverview = {
  lowStockThreshold: number;
  supportEmail: string | null;
  supportWhatsapp: string | null;
  /** Moneda por defecto guardada (AC-MR-43); puede no ser vendible hoy. */
  defaultCurrency: StoreCurrency;
  /** Monedas cobrables ahora (riel habilitado + bloqueo de release). */
  sellableCurrencies: StoreCurrency[];
  priceRoundingStep: string;
  resellerDiscountPct: string;
  minMarginPct: string;
  manualFulfillmentAlertMinutes: number;
  reservationTtlMinutes: number;
  providerLowBalanceUsd: string | null;
  fx: { rate: string; createdAt: string } | null;
  fxMissing: boolean;
};

export type SupportContact = { email: string | null; whatsapp: string | null };

type SettingsRow = {
  low_stock_threshold: number;
  support_email: string | null;
  support_whatsapp: string | null;
  default_currency: StoreCurrency;
  price_rounding_step: string;
  reseller_discount_pct: string;
  min_margin_pct: string;
  manual_fulfillment_alert_minutes: number;
  reservation_ttl_minutes: number;
  provider_low_balance_usd: string | null;
};

type FxRow = { rate: string; created_at: string };

const SETTINGS_SELECT = `SELECT low_stock_threshold,
       support_email::text AS support_email,
       support_whatsapp,
       default_currency,
       price_rounding_step::text AS price_rounding_step,
       reseller_discount_pct::text AS reseller_discount_pct,
       min_margin_pct::text AS min_margin_pct,
       manual_fulfillment_alert_minutes,
       reservation_ttl_minutes,
       provider_low_balance_usd::text AS provider_low_balance_usd
  FROM store_settings WHERE id = true`;

export async function readConfigOverview(
  db: Pick<Pool, "query">,
): Promise<ConfigOverview> {
  const settings = await db.query<SettingsRow>(SETTINGS_SELECT);
  const row = settings.rows[0];
  if (!row) throw new BusinessError(CONFIG_MISSING);

  const fx = await db.query<FxRow>(
    `SELECT rate::text AS rate, created_at::text AS created_at
       FROM exchange_rates
      WHERE base_currency = 'USD' AND quote_currency = 'BOB'
      ORDER BY created_at DESC, id DESC
      LIMIT 1`,
  );
  const rate = fx.rows[0] ?? null;
  const currency = await loadStoreCurrencyConfig(db);

  return {
    lowStockThreshold: row.low_stock_threshold,
    supportEmail: row.support_email,
    supportWhatsapp: row.support_whatsapp,
    defaultCurrency: row.default_currency,
    sellableCurrencies: currency.sellable,
    priceRoundingStep: row.price_rounding_step,
    resellerDiscountPct: row.reseller_discount_pct,
    minMarginPct: row.min_margin_pct,
    manualFulfillmentAlertMinutes: row.manual_fulfillment_alert_minutes,
    reservationTtlMinutes: row.reservation_ttl_minutes,
    providerLowBalanceUsd: row.provider_low_balance_usd,
    fx: rate ? { rate: rate.rate, createdAt: rate.created_at } : null,
    fxMissing: rate === null,
  };
}

/** 1 TX: `UPDATE` + `updated_by`; `updated_at` lo pone el trigger `set_updated_at()`. */
export async function updateLowStockThreshold(
  client: PoolClient,
  value: number,
  actorId: string,
): Promise<{ before: number; after: number }> {
  const beforeRow = await client.query<{ low_stock_threshold: number }>(
    `SELECT low_stock_threshold FROM store_settings WHERE id = true FOR UPDATE`,
  );
  const updated = await client.query<{ low_stock_threshold: number }>(
    `UPDATE store_settings
        SET low_stock_threshold = $1, updated_by = $2
      WHERE id = true
      RETURNING low_stock_threshold`,
    [value, actorId],
  );
  return {
    before: beforeRow.rows[0].low_stock_threshold,
    after: updated.rows[0].low_stock_threshold,
  };
}

/** Campos ausentes no se tocan; `null` limpia el canal (AC-CFG-6). */
export async function updateSupportContact(
  client: PoolClient,
  input: { email?: string | null; whatsapp?: string | null },
  actorId: string,
): Promise<{ before: SupportContact; after: SupportContact }> {
  const beforeRow = await client.query<{
    support_email: string | null;
    support_whatsapp: string | null;
  }>(
    `SELECT support_email::text AS support_email, support_whatsapp
       FROM store_settings WHERE id = true FOR UPDATE`,
  );
  const before: SupportContact = {
    email: beforeRow.rows[0].support_email,
    whatsapp: beforeRow.rows[0].support_whatsapp,
  };
  const email = input.email === undefined ? before.email : input.email;
  const whatsapp = input.whatsapp === undefined ? before.whatsapp : input.whatsapp;

  const updated = await client.query<{
    support_email: string | null;
    support_whatsapp: string | null;
  }>(
    `UPDATE store_settings
        SET support_email = $1, support_whatsapp = $2, updated_by = $3
      WHERE id = true
      RETURNING support_email::text AS support_email, support_whatsapp`,
    [email, whatsapp, actorId],
  );
  return {
    before,
    after: {
      email: updated.rows[0].support_email,
      whatsapp: updated.rows[0].support_whatsapp,
    },
  };
}

/**
 * AC-MR-43/AC-CFG-4: default de moneda editable por el Admin. La moneda guardada
 * puede no ser vendible hoy; el default efectivo resuelve el fallback (D10).
 */
export async function updateDefaultCurrency(
  client: PoolClient,
  value: StoreCurrency,
  actorId: string,
): Promise<{ before: StoreCurrency; after: StoreCurrency }> {
  const beforeRow = await client.query<{ default_currency: StoreCurrency }>(
    `SELECT default_currency FROM store_settings WHERE id = true FOR UPDATE`,
  );
  const updated = await client.query<{ default_currency: StoreCurrency }>(
    `UPDATE store_settings
        SET default_currency = $1, updated_by = $2
      WHERE id = true
      RETURNING default_currency`,
    [value, actorId],
  );
  return {
    before: beforeRow.rows[0].default_currency,
    after: updated.rows[0].default_currency,
  };
}
