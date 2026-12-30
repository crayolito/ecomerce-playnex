/**
 * Cliente de trabajo del tick (U5): wrapper tipado por proveedor con la sonda
 * del breaker incluida. El dominio (`retry-pending-orders`) despacha por el
 * `kind` sin conocer adapters; el mapeo proveedor→adapter vive en un solo
 * punto (composition root / fakes), y los tipos de trabajo declaran sólo los
 * métodos que cada flujo consume.
 */
import type { ZonaMovieClient } from "../ports/zonamovie-client";
import type { CentralOneClient } from "../ports/centralone-client";
import type { HexzClient } from "../ports/hexz-client";
import type { ProviderWorkMethods } from "../ports/provider-types";

/** Métodos que consume el flujo de creación/reconciliación de ZonaMovie. */
export type ZonaMovieWorkMethods = Pick<ZonaMovieClient, "lines" | "line" | "createLine">;
/** Métodos que consume el flujo de creación/reconciliación de proveedores por orden. */
export type ProviderOrderWorkMethods = ProviderWorkMethods;

export type CentralOneWorkClient = {
  kind: "centralone";
  client: ProviderOrderWorkMethods;
  /** Sonda del breaker: UNA petición barata (`GET /balance`). */
  probe: () => Promise<boolean>;
};
export type HexzWorkClient = {
  kind: "hexz";
  client: ProviderOrderWorkMethods;
  /** Sonda del breaker: UNA petición barata (`GET /balance`). */
  probe: () => Promise<boolean>;
};
export type ZonaMovieWorkClient = {
  kind: "zonamovie";
  client: ZonaMovieWorkMethods;
  /** Sonda del breaker: UNA petición barata (`GET /credits`). */
  probe: () => Promise<boolean>;
};
export type WorkClient = CentralOneWorkClient | HexzWorkClient | ZonaMovieWorkClient;

/** Ensambla el work client de ZonaMovie (composition root y fakes de test). */
export function zonaMovieWork(
  client: ZonaMovieWorkMethods,
  probe?: () => Promise<boolean>,
): ZonaMovieWorkClient {
  return {
    kind: "zonamovie",
    client,
    probe:
      probe ??
      (async () => {
        const full = client as ZonaMovieWorkMethods & Pick<ZonaMovieClient, "credits">;
        if (typeof full.credits === "function") return full.credits().then((c) => c.ok);
        return true;
      }),
  };
}

/** Ensambla el work client de Central One (composition root y fakes de test). */
export function centraloneWork(
  client: ProviderOrderWorkMethods & Partial<Pick<CentralOneClient, "getBalance">>,
  probe?: () => Promise<boolean>,
): CentralOneWorkClient {
  return {
    kind: "centralone",
    client,
    probe:
      probe ??
      (async () => {
        if (typeof client.getBalance === "function") return client.getBalance().then((c) => c.ok);
        return true;
      }),
  };
}

/** Ensambla el work client de Hexz (composition root y fakes de test). */
export function hexzWork(
  client: ProviderOrderWorkMethods & Partial<Pick<HexzClient, "getBalance">>,
  probe?: () => Promise<boolean>,
): HexzWorkClient {
  return {
    kind: "hexz",
    client,
    probe:
      probe ??
      (async () => {
        if (typeof client.getBalance === "function") return client.getBalance().then((c) => c.ok);
        return true;
      }),
  };
}
