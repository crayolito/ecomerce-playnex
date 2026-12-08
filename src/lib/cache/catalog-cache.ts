import "server-only";
import { revalidateTag } from "next/cache";
import { tagsForInvalidation, type CatalogInvalidationKind } from "./catalog-tags";

/**
 * `{ expire: 0 }`: un precio viejo nunca se sirve como stale (dinero → corrección antes que velocidad).
 * Solo Server Actions / Route Handlers.
 */
export function invalidateCatalog(kind: CatalogInvalidationKind): void {
  for (const tag of tagsForInvalidation(kind)) {
    revalidateTag(tag, { expire: 0 });
  }
}

export const invalidateCatalogPrices = (): void => invalidateCatalog("price");
export const invalidateCatalogFx = (): void => invalidateCatalog("fx");
