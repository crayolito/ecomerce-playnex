import "server-only";
import { cookies } from "next/headers";
import type { StoreCurrencyConfig } from "../../../lib/currency/store-currency-availability";
import { deriveStoreCurrencyConfig } from "../../../lib/currency/store-currency-availability";
import {
  CURRENCY_COOKIE,
  DEFAULT_STORE_CURRENCY,
  type StoreCurrency,
} from "../../../lib/currency/store-currency";
import { resolveEffectiveCurrency } from "../../../lib/currency/effective-currency";
import type { Queryable } from "../../../lib/db/queryable";
import { newCorrelationId } from "../../../lib/errors/correlation";
import type { logEvent } from "../../../lib/log/app-log";
import { whatsappHrefFromSetting } from "../../../lib/support/contact";
import { safeLogMessage } from "./home-view-helpers";

export type ChromeCurrencyState = StoreCurrencyConfig & {
  /** Moneda efectiva del request; `null` ⇒ ninguna moneda vendible. */
  effective: StoreCurrency | null;
};

type ChromeSnapshotRow = {
  default_currency: string | null;
  support_whatsapp: string | null;
  support_email: string | null;
  manual_fulfillment_alert_minutes: number | null;
  qr_enabled: boolean;
  wallet_enabled: boolean;
  binance_enabled: boolean;
  has_rate: boolean;
  wallet_balance_usd: string | null;
  wallet_fx_rate: string | null;
  payment_methods: unknown;
};

export type ChromePaymentMethod = {
  code: string;
  name: string;
};

export type ChromeSnapshot = {
  currencyState: ChromeCurrencyState;
  supportWhatsapp: string | null;
  supportEmail: string | null;
  manualFulfillmentAlertMinutes: number | null;
  walletBalanceUsd: string | null;
  walletFxRate: string | null;
  paymentMethods: ChromePaymentMethod[];
};

const EMPTY_CURRENCY: ChromeCurrencyState = {
  adminDefault: DEFAULT_STORE_CURRENCY,
  sellable: [],
  effective: null,
};

const CHROME_SNAPSHOT_SQL = `
SELECT
  (SELECT default_currency FROM store_settings WHERE id = true) AS default_currency,
  (SELECT support_whatsapp FROM store_settings WHERE id = true) AS support_whatsapp,
  (SELECT support_email::text FROM store_settings WHERE id = true) AS support_email,
  (SELECT manual_fulfillment_alert_minutes FROM store_settings WHERE id = true) AS manual_fulfillment_alert_minutes,
  COALESCE((SELECT is_enabled FROM payment_methods WHERE code = 'qr_bob'), false) AS qr_enabled,
  COALESCE((SELECT is_enabled FROM payment_methods WHERE code = 'wallet'), false) AS wallet_enabled,
  COALESCE((SELECT is_enabled FROM payment_methods WHERE code = 'binance_pay'), false) AS binance_enabled,
  COALESCE((
    SELECT json_agg(json_build_object('code', pm.code, 'name', pm.display_name) ORDER BY pm.position ASC, pm.code ASC)
    FROM payment_methods pm
    WHERE pm.is_enabled = true AND pm.code IN ('binance_pay', 'wallet')
  ), '[]'::json) AS payment_methods,
  EXISTS(
    SELECT 1 FROM exchange_rates
    WHERE base_currency = 'USD' AND quote_currency = 'BOB'
  ) AS has_rate,
  CASE WHEN $1::uuid IS NULL THEN NULL
       ELSE COALESCE((
         SELECT w.balance_usd FROM wallets w WHERE w.user_id = $1::uuid
       ), 0.00)::text
  END AS wallet_balance_usd,
  CASE WHEN $1::uuid IS NULL THEN NULL
       ELSE (
         SELECT rate::text FROM exchange_rates
         WHERE base_currency = 'USD' AND quote_currency = 'BOB'
         ORDER BY created_at DESC, id DESC LIMIT 1
       )
  END AS wallet_fx_rate
`;

function parseSupportEmail(value: string | null): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) return null;
  return trimmed;
}

function parseAlertMinutes(value: number | null): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    return null;
  }
  return Math.round(value);
}

// `qr_bob` queda oculto para el comprador (solo admin) aunque esté habilitado en BD.
const BUYER_VISIBLE_PAYMENT_CODES = new Set(["binance_pay", "wallet"]);

function parsePaymentMethods(value: unknown): ChromePaymentMethod[] {
  if (!Array.isArray(value)) return [];
  const methods: ChromePaymentMethod[] = [];
  for (const entry of value) {
    if (entry === null || typeof entry !== "object") continue;
    const record = entry as Record<string, unknown>;
    const code = record.code;
    const name = record.name;
    if (typeof code !== "string" || !BUYER_VISIBLE_PAYMENT_CODES.has(code)) continue;
    if (typeof name !== "string" || name.trim().length === 0) continue;
    methods.push({ code, name });
  }
  return methods;
}

/**
 * Snapshot del chrome en UNA query (settings + rieles/moneda + saldo real).
 * Cualquier fallo degrada a valores seguros y se loguea con correlationId; el
 * sitio no se cae por no poder leer header/footer.
 */
export async function loadChromeSnapshot(input: {
  db: Queryable;
  userId: string | null;
  cookieCurrency: string | null;
  /** País resuelto (cookie geográfica o IP); ausente = extranjero (`OTHER`). */
  geoCountry?: string | null;
  logger: typeof logEvent;
}): Promise<ChromeSnapshot> {
  try {
    const result = await input.db.query<ChromeSnapshotRow>(
      CHROME_SNAPSHOT_SQL,
      [input.userId],
    );
    const row = result.rows[0];
    const config = deriveStoreCurrencyConfig({
      adminDefaultRaw: row?.default_currency,
      qrEnabled: row?.qr_enabled === true,
      walletEnabled: row?.wallet_enabled === true,
      binanceEnabled: row?.binance_enabled === true,
      hasRate: row?.has_rate === true,
    });
    const effective = resolveEffectiveCurrency({
      cookie: input.cookieCurrency,
      country: input.geoCountry ?? "OTHER",
      adminDefault: config.adminDefault,
      sellable: config.sellable,
    });
    return {
      currencyState: { ...config, effective },
      supportWhatsapp: whatsappHrefFromSetting(row?.support_whatsapp ?? null),
      supportEmail: parseSupportEmail(row?.support_email ?? null),
      manualFulfillmentAlertMinutes: parseAlertMinutes(
        row?.manual_fulfillment_alert_minutes ?? null,
      ),
      walletBalanceUsd: row?.wallet_balance_usd ?? null,
      walletFxRate: row?.wallet_fx_rate ?? null,
      paymentMethods: parsePaymentMethods(row?.payment_methods),
    };
  } catch (error) {
    const message = safeLogMessage(error);
    input.logger("error", "home.support.error", {
      correlationId: newCorrelationId(),
      message,
    });
    input.logger("error", "home.currency.error", {
      correlationId: newCorrelationId(),
      message,
    });
    if (input.userId !== null) {
      input.logger("error", "home.wallet.error", {
        correlationId: newCorrelationId(),
        message,
      });
    }
    return {
      currencyState: EMPTY_CURRENCY,
      supportWhatsapp: null,
      supportEmail: null,
      manualFulfillmentAlertMinutes: null,
      walletBalanceUsd: null,
      walletFxRate: null,
      paymentMethods: [],
    };
  }
}

export async function readCurrencyCookie(): Promise<string | null> {
  try {
    const jar = await cookies();
    return jar.get(CURRENCY_COOKIE)?.value ?? null;
  } catch {
    return null;
  }
}

