import type { Queryable } from "../../entrega";
import type { ProviderAccount } from "../data/provider-accounts";
import { providerRequestLogger, type ProviderRequestRecord } from "../data/provider-requests";
import { vemperWork, zonaMovieWork, type WorkClient } from "../ports/work-client";
import { createVemperClient } from "../adapters/vemper/http-vemper-client";
import { createZonaMovieClient } from "../adapters/zonamovie/http-zonamovie-client";
import type { ZonaMovieClient } from "../ports/zonamovie-client";
import type { VemperClient } from "../ports/vemper-client";

/**
 * Superficie de sincronización: ZonaMovie expone planes/créditos; Vemper
 * productos/saldo/categorías. El union de `Pick` es lo que consume
 * `runProviderSync` y lo que devuelve `providerSyncClient` (sin casts).
 */
export type SyncClient =
  | Pick<ZonaMovieClient, "plans" | "credits">
  | Pick<VemperClient, "listProducts" | "getBalance" | "listCategories">;

/**
 * Composition root de la rama de sync/tick: la moneda de costo de la cuenta
 * decide el adapter (`CREDITS` → ZonaMovie, `USD` → Vemper). Antes
 * `provider-sync` y `tick` creaban siempre ZonaMovie, así que Vemper fallaba
 * contra el endpoint equivocado.
 */
export function providerSyncClient(
  account: Pick<ProviderAccount, "costCurrency">,
  correlationId: string,
  onAttempt: (record: ProviderRequestRecord) => void | Promise<void>,
): SyncClient {
  const options = { context: { correlationId }, onAttempt };
  return account.costCurrency === "CREDITS"
    ? createZonaMovieClient(options)
    : createVemperClient(options);
}

/** Variante que ata el registro de intentos a la BD del job/route. */
export function providerSyncClientForPool(
  account: Pick<ProviderAccount, "costCurrency">,
  correlationId: string,
  db: Queryable,
): SyncClient {
  return providerSyncClient(account, correlationId, providerRequestLogger(db));
}

/**
 * Work client del tick: reusa el cliente de sync ya despachado por moneda y lo
 * envuelve en el puerto de trabajo (`zonaMovieWork`/`vemperWork`). Sin casts:
 * cada rama conoce el cliente concreto.
 */
export function providerWorkClient(
  account: Pick<ProviderAccount, "costCurrency">,
  correlationId: string,
  db: Queryable,
): WorkClient {
  const options = { context: { correlationId }, onAttempt: providerRequestLogger(db) };
  return account.costCurrency === "CREDITS"
    ? zonaMovieWork(createZonaMovieClient(options))
    : vemperWork(createVemperClient(options));
}
