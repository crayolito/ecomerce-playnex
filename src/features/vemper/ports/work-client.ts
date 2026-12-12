/**
 * Cliente de trabajo del tick (U5): wrapper tipado por proveedor con la sonda
 * del breaker incluida. El dominio (`retry-pending-orders`) despacha por el
 * `kind` sin conocer adapters; el mapeo proveedor→adapter vive en un solo
 * punto (composition root / fakes), y los tipos de trabajo declaran sólo los
 * métodos que cada flujo consume.
 */
import type { ZonaMovieClient } from "../ports/zonamovie-client";
import type { VemperClient } from "../ports/vemper-client";

/** Métodos que consume el flujo de creación/reconciliación de ZonaMovie. */
export type ZonaMovieWorkMethods = Pick<ZonaMovieClient, "lines" | "line" | "createLine">;
/** Métodos que consume el flujo de creación/reconciliación de Vemper. */
export type VemperWorkMethods = Pick<VemperClient, "createOrder" | "getOrder">;

export type VemperWorkClient = {
  kind: "vemper";
  client: VemperWorkMethods;
  /** Sonda del breaker: UNA petición barata (`GET /balance`). */
  probe: () => Promise<boolean>;
};
export type ZonaMovieWorkClient = {
  kind: "zonamovie";
  client: ZonaMovieWorkMethods;
  /** Sonda del breaker: UNA petición barata (`GET /credits`). */
  probe: () => Promise<boolean>;
};
export type WorkClient = VemperWorkClient | ZonaMovieWorkClient;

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
        // El cliente completo tiene `credits`; los fakes podrían no tenerlo.
        const full = client as ZonaMovieWorkMethods & Pick<ZonaMovieClient, "credits">;
        if (typeof full.credits === "function") return full.credits().then((c) => c.ok);
        return true;
      }),
  };
}

/** Ensambla el work client de Vemper (composition root y fakes de test). */
export function vemperWork(
  client: VemperWorkMethods,
  probe?: () => Promise<boolean>,
): VemperWorkClient {
  return {
    kind: "vemper",
    client,
    probe:
      probe ??
      (async () => {
        const full = client as VemperWorkMethods & Pick<VemperClient, "getBalance">;
        if (typeof full.getBalance === "function") return full.getBalance().then((c) => c.ok);
        return true;
      }),
  };
}
