import "server-only";
import { cache } from "react";
import { readCurrencyPreference } from "../../../lib/currency/read-currency";
import { readPriceRegion } from "../../../lib/currency/request-geo";
import { getSession } from "../../../lib/session/get-session";
import type { RequestPriceContext } from "./request-prices";

/**
 * Rol (sesión) + moneda (cookie) + región (IP) del request actual. `React.cache` solo deduplica dentro del
 * mismo render del servidor: un listado con N tarjetas hace UNA lectura de sesión, y nada
 * sobrevive entre requests (a diferencia de `'use cache'`, que acá está prohibido).
 * Lee cookies → solo dentro de `<Suspense>` (cacheComponents).
 */
export const getRequestPriceContext = cache(async (): Promise<RequestPriceContext> => {
  const [session, currency, region] = await Promise.all([
    getSession(),
    readCurrencyPreference(),
    readPriceRegion(),
  ]);
  return { session, currency, region };
});
