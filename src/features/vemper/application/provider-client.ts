import type { Queryable } from "../../entrega";
import type { ProviderAccount } from "../data/provider-accounts";
import { providerRequestLogger, type ProviderRequestRecord } from "../data/provider-requests";
import {
  centraloneWork,
  hexzWork,
  zonaMovieWork,
  type WorkClient,
} from "../ports/work-client";
import { createCentralOneClient } from "../adapters/centralone/http-centralone-client";
import { createHexzClient } from "../adapters/hexz/http-hexz-client";
import { createZonaMovieClient } from "../adapters/zonamovie/http-zonamovie-client";
import type { ZonaMovieClient } from "../ports/zonamovie-client";
import type { CentralOneClient } from "../ports/centralone-client";
import type { HexzClient } from "../ports/hexz-client";

/**
 * Superficie de sincronización: ZonaMovie expone planes/créditos; Central One
 * y Hexz exponen catálogo/saldo. El union de `Pick` es lo que consume
 * `runProviderSync` y lo que devuelve `providerSyncClient` (sin casts).
 */
export type SyncClient =
  | Pick<ZonaMovieClient, "plans" | "credits">
  | Pick<CentralOneClient, "getBalance" | "listCatalog">
  | Pick<HexzClient, "getBalance" | "listCatalog">;

export type ProviderAccountRouting = {
  provider?: string;
  costCurrency?: "USD" | "CREDITS";
};

/** Resuelve el proveedor de la cuenta; `CREDITS` sin nombre sigue siendo ZonaMovie. */
function routeProvider(account: ProviderAccountRouting): string {
  if (account.provider) return account.provider;
  if (account.costCurrency === "CREDITS") return "zonamovie";
  return "centralone";
}

/**
 * Composition root de sync/tick: el `provider` de la cuenta decide el adapter
 * (centralone | hexz | zonamovie), nunca la moneda de costo.
 */
export function providerSyncClient(
  account: ProviderAccountRouting,
  correlationId: string,
  onAttempt: (record: ProviderRequestRecord) => void | Promise<void>,
): SyncClient {
  const options = { context: { correlationId }, onAttempt };
  const provider = routeProvider(account);
  if (provider === "zonamovie") return createZonaMovieClient(options);
  if (provider === "centralone") return createCentralOneClient(options);
  if (provider === "hexz") return createHexzClient(options);
  throw new Error(`proveedor no soportado: ${provider}`);
}

/** Variante que ata el registro de intentos a la BD del job/route. */
export function providerSyncClientForPool(
  account: ProviderAccountRouting,
  correlationId: string,
  db: Queryable,
): SyncClient {
  return providerSyncClient(account, correlationId, providerRequestLogger(db));
}

/**
 * Work client del tick: reusa el cliente ya despachado por `provider` y lo
 * envuelve en el puerto de trabajo (`zonaMovieWork` / `centraloneWork` /
 * `hexzWork`).
 */
export function providerWorkClient(
  account: Pick<ProviderAccount, "provider" | "costCurrency">,
  correlationId: string,
  db: Queryable,
): WorkClient {
  const options = { context: { correlationId }, onAttempt: providerRequestLogger(db) };
  const provider = routeProvider(account);
  if (provider === "zonamovie") return zonaMovieWork(createZonaMovieClient(options));
  if (provider === "centralone") return centraloneWork(createCentralOneClient(options));
  if (provider === "hexz") return hexzWork(createHexzClient(options));
  throw new Error(`proveedor no soportado: ${provider}`);
}
