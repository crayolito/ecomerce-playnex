import "server-only";
import { readCurrencyPreference } from "../../../lib/currency/read-currency";
import { resolveWalletView, type WalletView } from "../../../lib/currency/wallet-money";
import type { Queryable } from "../../../lib/db/queryable";
import { loadLatestUsdToBobRate } from "../../product-detail/lib/price-fx";

/** Same effective currency as the store and the same rate used to quote topups. */
export async function loadWalletView(db: Queryable): Promise<WalletView> {
  const [currency, fxRate] = await Promise.all([
    readCurrencyPreference(),
    loadLatestUsdToBobRate(db),
  ]);
  return resolveWalletView(currency, fxRate);
}
