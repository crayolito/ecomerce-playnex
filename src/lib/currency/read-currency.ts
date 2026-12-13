import "server-only";
import { cookies } from "next/headers";
import { getPool } from "../db/pool";
import { resolveEffectiveCurrency } from "./effective-currency";
import {
  loadStoreCurrencyConfig,
  type StoreCurrencyConfig,
} from "./store-currency-availability";
import { CURRENCY_COOKIE, type StoreCurrency } from "./store-currency";

export type StoreCurrencyState = StoreCurrencyConfig & {
  /** Moneda efectiva del request; `null` ⇒ ninguna moneda vendible. */
  effective: StoreCurrency | null;
};

/**
 * Estado completo de moneda del request (spec `moneda-region`): cookie vendible
 * > default efectivo del Admin. Lee cookies y `store_settings`/`payment_methods`.
 */
export async function readStoreCurrencyState(): Promise<StoreCurrencyState> {
  const jar = await cookies();
  const config = await loadStoreCurrencyConfig(getPool());
  const effective = resolveEffectiveCurrency({
    cookie: jar.get(CURRENCY_COOKIE)?.value,
    country: null,
    adminDefault: config.adminDefault,
    sellable: config.sellable,
  });
  return { ...config, effective };
}

/**
 * Moneda para display y cotización (default: intención del Admin si nada es
 * vendible). Leer cookies hace dinámico al llamador (PriceSlot).
 */
export async function readCurrencyPreference(): Promise<StoreCurrency> {
  const state = await readStoreCurrencyState();
  return state.effective ?? state.adminDefault;
}
