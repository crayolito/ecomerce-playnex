import type { ZonaMovieClient } from "../ports/zonamovie-client";
import {
  findLineByNotes,
  normalizeLinesPage,
  type NormalizedLine,
} from "../domain/zonamovie-shape";
import { RECONCILE_MAX_PAGES, shouldKeepScanning } from "../domain/reconcile-window";

/**
 * Scan de reconciliación (Z3.3): la API **no** filtra por `notes`, así que se
 * pagina del lado nuestro hasta encontrar `playnex:<order_item_id>`.
 * `inconclusive` (fallo o tope de páginas) jamás habilita un `POST /lines`
 * (AC-V41: nunca crear a ciegas). `absent` sí, porque el scan terminó completo.
 */
export type ReconcileScan =
  | { kind: "found"; line: NormalizedLine }
  | { kind: "absent" }
  | { kind: "inconclusive"; reason: string };

export const RECONCILE_PER_PAGE = 200;

export async function scanForLine(
  client: Pick<ZonaMovieClient, "lines">,
  externalRef: string,
  options: { perPage?: number } = {},
): Promise<ReconcileScan> {
  const perPage = Math.min(200, Math.max(1, options.perPage ?? RECONCILE_PER_PAGE));
  for (let page = 1; page <= RECONCILE_MAX_PAGES; page++) {
    const call = await client.lines({ page, perPage });
    if (!call.ok) {
      return { kind: "inconclusive", reason: `GET /lines ${call.kind}` };
    }
    const parsed = normalizeLinesPage(call.body);
    const found = findLineByNotes(parsed.items, externalRef);
    if (found) return { kind: "found", line: found };

    const reachedEnd =
      parsed.items.length < perPage ||
      (parsed.total !== null && page * perPage >= parsed.total);
    if (reachedEnd) return { kind: "absent" };
    const keep = shouldKeepScanning({
      page,
      itemCount: parsed.items.length,
      perPage,
      total: parsed.total,
    });
    if (!keep) return { kind: "inconclusive", reason: "scan truncado por tope de páginas" };
  }
  return { kind: "inconclusive", reason: "scan truncado por tope de páginas" };
}
