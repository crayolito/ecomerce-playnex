import "server-only";
import type { Pool } from "pg";
import type { StoreCurrency } from "./store-currency";

/**
 * Disponibilidad de moneda por riel (spec `moneda-region`, D5/D10).
 *
 * Una moneda es vendible solo si tiene al menos un método de pago habilitado y
 * no arrastra un bloqueo de release:
 *   - BOB: `qr_bob`/`wallet` habilitados por el Admin **y** tasa USD→BOB vigente.
 *   - USD: `binance_pay` habilitado (se auto-habilita solo con credenciales).
 * Sin filas / todo apagado ⇒ la tienda queda "sin método de pago".
 *
 * Fuente única: la usan el selector, el default efectivo y el checkout. No hace
 * I/O fuera de las dos lecturas de abajo.
 */

type Queryable = Pick<Pool, "query">;

export type StoreCurrencyConfig = {
  /** Intención guardada por el Admin (`store_settings.default_currency`). */
  adminDefault: StoreCurrency;
  /** Monedas cobrables ahora; el orden es estable (BOB, USD). */
  sellable: StoreCurrency[];
};

const BOB_METHODS = ["qr_bob", "wallet"] as const;

export type StoreCurrencyFlags = {
  adminDefaultRaw: string | null | undefined;
  qrEnabled: boolean;
  walletEnabled: boolean;
  binanceEnabled: boolean;
  hasRate: boolean;
};

/**
 * Derivación pura compartida por la lectura multi-query (`loadStoreCurrencyConfig`)
 * y el snapshot de una sola query del chrome. Misma regla: BOB si hay riel local
 * habilitado y tasa FX; USD si `binance_pay` está habilitado.
 */
export function deriveStoreCurrencyConfig(
  flags: StoreCurrencyFlags,
): StoreCurrencyConfig {
  const adminDefault: StoreCurrency =
    flags.adminDefaultRaw === "BOB" || flags.adminDefaultRaw === "USD"
      ? flags.adminDefaultRaw
      : "BOB";
  const sellable: StoreCurrency[] = [];
  if ((flags.qrEnabled || flags.walletEnabled) && flags.hasRate) {
    sellable.push("BOB");
  }
  if (flags.binanceEnabled) sellable.push("USD");
  return { adminDefault, sellable };
}

export async function loadStoreCurrencyConfig(
  db: Queryable,
): Promise<StoreCurrencyConfig> {
  const settings = await db.query<{ default_currency: StoreCurrency }>(
    `SELECT default_currency FROM store_settings WHERE id = true`,
  );
  // La columna nace con DEFAULT 'BOB'; si no hay fila (BD incompleta) el
  // contrato igual necesita un default, y la migración es la fuente de verdad.
  const adminDefault = settings.rows[0]?.default_currency ?? "BOB";

  const methods = await db.query<{ code: string; is_enabled: boolean }>(
    `SELECT code, is_enabled FROM payment_methods
     WHERE code = ANY($1::text[])`,
    [[...BOB_METHODS, "binance_pay"]],
  );
  const enabled = new Set(
    methods.rows.filter((row) => row.is_enabled).map((row) => row.code),
  );

  const rate = await db.query<{ ok: number }>(
    `SELECT 1 AS ok FROM exchange_rates
     WHERE base_currency = 'USD' AND quote_currency = 'BOB'
     LIMIT 1`,
  );
  const hasRate = rate.rows.length > 0;

  return deriveStoreCurrencyConfig({
    adminDefaultRaw: adminDefault,
    qrEnabled: enabled.has("qr_bob"),
    walletEnabled: enabled.has("wallet"),
    binanceEnabled: enabled.has("binance_pay"),
    hasRate,
  });
}
