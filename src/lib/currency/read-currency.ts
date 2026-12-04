import "server-only";
import { cookies } from "next/headers";
import { CURRENCY_COOKIE, parseStoreCurrency, type StoreCurrency } from "./store-currency";

/** Lee la moneda elegida en el selector; leer cookies hace dinámico al llamador (PriceSlot). */
export async function readCurrencyPreference(): Promise<StoreCurrency> {
  const jar = await cookies();
  return parseStoreCurrency(jar.get(CURRENCY_COOKIE)?.value);
}
