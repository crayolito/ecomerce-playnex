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
  qr_enabled: boolean;
  wallet_enabled: boolean;
  binance_enabled: boolean;
  has_rate: boolean;
  wallet_centavos: string | null;
};

export type ChromeSnapshot = {
  currencyState: ChromeCurrencyState;
  supportWhatsapp: string | null;
  walletBalanceCentavos: number | null;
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
  COALESCE((SELECT is_enabled FROM payment_methods WHERE code = 'qr_bob'), false) AS qr_enabled,
  COALESCE((SELECT is_enabled FROM payment_methods WHERE code = 'wallet'), false) AS wallet_enabled,
  COALESCE((SELECT is_enabled FROM payment_methods WHERE code = 'binance_pay'), false) AS binance_enabled,
  EXISTS(
    SELECT 1 FROM exchange_rates
    WHERE base_currency = 'USD' AND quote_currency = 'BOB'
  ) AS has_rate,
  CASE WHEN $1::uuid IS NULL THEN NULL
       ELSE COALESCE((
         SELECT ROUND(COALESCE(w.balance, 0) * 100)::bigint
         FROM wallets w WHERE w.user_id = $1::uuid
       ), 0)::text
  END AS wallet_centavos
`;

function parseWalletCentavos(value: string | null): number | null {
  if (value === null) return null;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : null;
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
      country: null,
      adminDefault: config.adminDefault,
      sellable: config.sellable,
    });
    return {
      currencyState: { ...config, effective },
      supportWhatsapp: whatsappHrefFromSetting(row?.support_whatsapp ?? null),
      walletBalanceCentavos: parseWalletCentavos(row?.wallet_centavos ?? null),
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
      walletBalanceCentavos: null,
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

