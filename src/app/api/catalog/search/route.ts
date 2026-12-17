import { getPool } from "../../../../lib/db/pool";
import { VALIDATION_FAILED } from "../../../../lib/errors/codes";
import { BusinessError } from "../../../../lib/errors/problem";
import {
  requestProblemResponse,
  withRequestCorrelation,
} from "../../../../lib/errors/route-response";
import { resolveClientIp } from "../../../../lib/net/client-ip";
import {
  parseSearchQuery,
  queryCatalogSearch,
} from "../../../../features/category-listing/lib/catalog-queries";
import { guardCatalogRead } from "../../../../features/category-listing/lib/catalog-guard";
import { assertRateLimit } from "../../../../features/checkout/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const INSTANCE = "/api/catalog/search";
const NO_STORE = { "cache-control": "no-store" } as const;

/** Búsqueda rápida del header: debounce en cliente + tope por IP. */
const SEARCH_RATE_LIMIT = {
  limit: 60,
  windowMs: 60 * 1000,
} as const;

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const raw = url.searchParams.get("q") ?? undefined;

  try {
    const ip = resolveClientIp(request) ?? "unknown";
    assertRateLimit({ key: `catalog:search:${ip}`, ...SEARCH_RATE_LIMIT });

    // `q` presente pero de 1 carácter: validación explícita.
    const rawValue = raw?.replace(/\s+/g, " ").trim() ?? "";
    if (rawValue.length > 0 && rawValue.length < 2) {
      throw new BusinessError(VALIDATION_FAILED, "q debe tener al menos 2 caracteres");
    }
    const term = parseSearchQuery(raw);
    if (term === null) {
      return withRequestCorrelation(
        Response.json({ data: { items: [], total: 0 } }, { status: 200, headers: NO_STORE }),
        request,
      );
    }

    const result = await guardCatalogRead(() =>
      queryCatalogSearch(getPool(), {
        q: term,
        cloudName: process.env.CLOUDINARY_CLOUD_NAME,
      }),
    );
    return withRequestCorrelation(
      Response.json({ data: result }, { status: 200, headers: NO_STORE }),
      request,
    );
  } catch (error) {
    return requestProblemResponse({
      error,
      request,
      instance: INSTANCE,
      event: "catalog.search.failed",
      headers: NO_STORE,
    });
  }
}
