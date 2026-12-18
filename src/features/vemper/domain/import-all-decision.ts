import type { ImportableMirrorVariant } from "../data/provider-import";

/**
 * Decisión pura de importación masiva («Traer todos los productos»).
 *
 * Separa qué se hace con cada ítem del espejo de las escrituras SQL, para que
 * las reglas de no-pisado sean testeables sin base de datos:
 * - ítem no apto (inválido, pendiente, inactivo, faltante, ya vinculado) ⇒ se
 *   omite con un motivo estable, sin tocar el catálogo local.
 * - ítem apto sin producto local (por `external_product_id`) ⇒ producto nuevo
 *   `hidden`/`is_new`, variante nueva habilitada (el producto oculto no publica).
 * - ítem apto con producto local ⇒ nunca se pisa el producto; solo se agrega
 *   la variante faltante con `is_enabled=false` (stock espejado visible por la
 *   vista `v_variant_availability`, nunca copiado a `stock_quantity`).
 */

export type BulkImportMirrorItem = ImportableMirrorVariant & {
  /** Categorías del proveedor a las que pertenece el ítem (`category_external_ids`). */
  categoryExternalIds: string[];
  /** Stock espejado del proveedor (puede ser `null` = sin dato). */
  stock: number | null;
};

export type BulkImportSkipReason =
  | "INVALID"
  | "NOT_VALIDATED"
  | "INACTIVE"
  | "MISSING"
  | "ALREADY_LINKED";

export type BulkImportDecision =
  | { kind: "skip"; reason: BulkImportSkipReason }
  | { kind: "create_product"; groupKey: string; categoryExternalId: string | null }
  | { kind: "add_variant"; groupKey: string; categoryExternalId: string | null };

/** Motivo de omisión para un ítem que no se puede importar; `null` = apto. */
export function bulkSkipReason(item: Pick<BulkImportMirrorItem, "validationStatus" | "isActive" | "missingSince" | "linkedVariants">): BulkImportSkipReason | null {
  if (item.validationStatus === "invalid") return "INVALID";
  if (item.validationStatus === "pending") return "NOT_VALIDATED";
  if (!item.isActive) return "INACTIVE";
  if (item.missingSince !== null) return "MISSING";
  if (item.linkedVariants > 0) return "ALREADY_LINKED";
  return null;
}

/**
 * Clave de agrupación del producto local: los precios del mismo
 * `external_product_id` comparten producto; sin él (ZonaMovie), cada ítem es
 * su propio producto.
 */
export function bulkGroupKey(item: Pick<BulkImportMirrorItem, "externalProductId" | "externalPriceId">): string {
  return item.externalProductId ?? `price:${item.externalPriceId}`;
}

/** Categoría del proveedor a usar: la primera declarada por el ítem, o `null`. */
export function bulkCategoryExternalId(item: Pick<BulkImportMirrorItem, "categoryExternalIds">): string | null {
  return item.categoryExternalIds[0] ?? null;
}

/**
 * Decide qué hacer con un ítem dado el estado actual del grupo:
 * `productExists` = ya hay producto local para el grupo (creado antes o en
 * esta misma corrida). No decide por `linkedVariants` del grupo: cada ítem
 * apto que llega acá todavía no está vinculado.
 */
export function decideBulkImport(
  item: BulkImportMirrorItem,
  productExists: boolean,
): BulkImportDecision {
  const reason = bulkSkipReason(item);
  if (reason) return { kind: "skip", reason };
  return {
    kind: productExists ? "add_variant" : "create_product",
    groupKey: bulkGroupKey(item),
    categoryExternalId: bulkCategoryExternalId(item),
  };
}

/**
 * Normaliza un nombre de categoría del proveedor a slug base. Nunca devuelve
 * vacío que colisione: cae a `cat-<externalId>`.
 */
export function categorySlugBase(name: string | null, fallback: string): string {
  const slug = (name ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 100);
  return slug || `cat-${fallback.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 60)}`;
}

/** `true` si el producto nuevo debe nacer oculto y marcado (política del import). */
export function bulkNewProductState(): { status: "hidden"; isNew: true } {
  return { status: "hidden", isNew: true };
}

/** `is_enabled` de la variante según si el producto ya existía: variante nueva de producto existente ⇒ `false`. */
export function bulkVariantEnabled(productExists: boolean): boolean {
  return !productExists;
}
