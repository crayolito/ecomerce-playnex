import { z } from "zod";
import type { PoolClient } from "pg";
import { BusinessError } from "../../../lib/errors/problem";
import { PROVIDER_ACCOUNT_NOT_FOUND } from "../../../lib/errors/codes";
import { parseInputSchema } from "../../product-detail/lib/input-schema";
import { buildInputSchemaFromProviderFields } from "../domain/input-schema-from-provider";
import { runAdminMutation, type ActionResult, type AdminDeps } from "../../admin/data";
import type { MutationOutcome } from "../../admin/data/admin-mutation";
import { getProviderAccount } from "../data/provider-accounts";
import {
  findImportedProductId,
  insertImportedProduct,
  insertImportedVariant,
  loadImportMarginPct,
  uniqueProductSlug,
} from "../data/provider-import";
import {
  assignCategoryIfEmpty,
  findLocalCategoryForProvider,
  insertHiddenCategory,
  loadAllMirrorItems,
  propagateMirrorCosts,
  uniqueCategorySlug,
} from "../data/provider-import-all";
import { listProviderCategories } from "../data/provider-categories";
import {
  categorySlugBase,
  decideBulkImport,
  bulkGroupKey,
  bulkNewProductState,
  bulkVariantEnabled,
  type BulkImportMirrorItem,
} from "../domain/import-all-decision";

/**
 * «Traer todos los productos» de un proveedor (F6): importa todos los ítems
 * válidos no vinculados del espejo sin exigir selección ni categoría local.
 *
 * - Authz/rate limit/audit por `runAdminMutation` (mismo orquestador admin).
 * - Reutiliza el pipeline del import manual: espejo → producto oculto con
 *   `is_new` → variante `derived` con costo del espejo.
 * - No pisa ediciones del admin: producto existente conserva título, estado,
 *   descripción, precios e imágenes; solo se le agrega la variante faltante
 *   (deshabilitada) y, si está vacía, la categoría del proveedor.
 * - Categorías del proveedor: se reutilizan por slug/nombre; las nuevas nacen
 *   `status='hidden'`.
 * - Cada ítem corre en su propio SAVEPOINT: un error no tumba el lote.
 * - Propaga el costo del espejo a variantes ya vinculadas (solo costo/stock/
 *   disponibilidad: campos de origen proveedor).
 */

const providerId = z.string().regex(/^[a-z][a-z0-9_]{1,31}$/, "proveedor inválido");

export const importAllProviderProductsSchema = z.strictObject({
  provider: providerId,
});

export type ImportAllProviderProductsResult = {
  provider: string;
  productsCreated: number;
  variantsCreated: number;
  variantsExisting: number;
  categoriesCreated: number;
  /** Variantes ya vinculadas cuyo costo se actualizó desde el espejo. */
  costsUpdated: number;
  skipped: Array<{ externalPriceId: string; reason: string }>;
};

/** `admin:provider-import-all:<userId>` — 10/h por admin (acción masiva). */
const IMPORT_ALL_RATE_LIMIT = { limit: 10, windowMs: 60 * 60_000 };

export async function importAllProviderProducts(
  deps: AdminDeps,
  raw: unknown,
): Promise<ActionResult<ImportAllProviderProductsResult>> {
  return runAdminMutation(deps, raw, {
    action: "provider.products.import_all",
    entityType: "provider",
    invalidate: "price",
    schema: importAllProviderProductsSchema,
    rateLimit: {
      key: (session) => `admin:provider-import-all:${session.userId}`,
      ...IMPORT_ALL_RATE_LIMIT,
    },
    mutate: async (client, input): Promise<MutationOutcome<ImportAllProviderProductsResult>> => {
      const account = await getProviderAccount(client, input.provider);
      if (!account) throw new BusinessError(PROVIDER_ACCOUNT_NOT_FOUND);
      if (!account.enabled) throw new BusinessError(PROVIDER_ACCOUNT_NOT_FOUND);

      const items = await loadAllMirrorItems(client, input.provider);
      const marginPct = await loadImportMarginPct(client);
      const providerCategories = await listProviderCategories(client, input.provider);
      const categoryMeta = new Map(
        providerCategories.map((category) => [category.externalId, { name: category.name, slug: category.slug }]),
      );

      const result: ImportAllProviderProductsResult = {
        provider: input.provider,
        productsCreated: 0,
        variantsCreated: 0,
        variantsExisting: 0,
        categoriesCreated: 0,
        costsUpdated: 0,
        skipped: [],
      };
      /** Grupos ya resueltos en esta corrida: `groupKey` → `productId` (null = no había producto). */
      const resolvedGroups = new Map<string, string>();
      /** Categorías locales resueltas por `externalId` en esta corrida. */
      const localCategoryByExternalId = new Map<string, string | null>();

      for (const item of items) {
        const groupKey = bulkGroupKey(item);
        const groupProductId = resolvedGroups.get(groupKey) ?? null;
        const decision = decideBulkImport(item, groupProductId !== null);

        if (decision.kind === "skip") {
          result.skipped.push({ externalPriceId: item.externalPriceId, reason: decision.reason });
          continue;
        }

        await client.query("SAVEPOINT provider_import_all_item");
        try {
          // Relectura del producto existente del grupo (solo si no se resolvió aún).
          let productExists = groupProductId !== null;
          let productId = groupProductId;
          if (!productExists) {
            productId =
              item.externalProductId === null
                ? null
                : await findImportedProductId(client, input.provider, item.externalProductId);
            productExists = productId !== null;
            if (productExists && productId !== null) resolvedGroups.set(groupKey, productId);
          }

          if (!productExists) {
            const categoryId = await resolveLocalCategory(client, item, categoryMeta, localCategoryByExternalId, result);
            const title = item.externalTitle ?? item.externalName ?? item.externalPriceId;
            const state = bulkNewProductState();
            productId = await insertImportedProduct(client, {
              categoryId,
              title,
              slug: await uniqueProductSlug(client, slugify(title) || `p-${item.externalPriceId}`),
              description: readRawString(item.raw, ["product", "description"]),
              instructions: readRawString(item.raw, ["product", "redeem"]),
              isNew: state.isNew,
            });
            resolvedGroups.set(groupKey, productId);
            result.productsCreated += 1;
          } else if (productId !== null) {
            // No-pisado: a un producto existente solo se le asigna categoría si
            // estaba vacía; jamás se sobreescribe una elegida por el admin.
            const categoryId = await resolveLocalCategory(client, item, categoryMeta, localCategoryByExternalId, result);
            if (categoryId) await assignCategoryIfEmpty(client, productId, categoryId);
          }

          if (productId === null) throw new Error("import-all: producto sin id");

          await insertImportedVariant(client, {
            productId,
            name: item.externalName ?? item.externalTitle ?? item.externalPriceId,
            providerVariantId: item.id,
            cost: item.cost,
            inputSchema: inputSchemaFor(item),
            marginPct,
            isEnabled: bulkVariantEnabled(productExists),
          });
          await client.query("RELEASE SAVEPOINT provider_import_all_item");
          if (productExists) result.variantsExisting += 1;
          else result.variantsCreated += 1;
        } catch {
          await client.query("ROLLBACK TO SAVEPOINT provider_import_all_item");
          result.skipped.push({ externalPriceId: item.externalPriceId, reason: "IMPORT_FAILED" });
        }
      }

      result.costsUpdated = await propagateMirrorCosts(client, input.provider);

      return {
        entityId: input.provider,
        before: null,
        after: {
          productsCreated: result.productsCreated,
          variantsCreated: result.variantsCreated,
          variantsExisting: result.variantsExisting,
          categoriesCreated: result.categoriesCreated,
          costsUpdated: result.costsUpdated,
          skipped: result.skipped.length,
        },
        data: result,
      };
    },
  });
}

type CategoryMeta = { name: string | null; slug: string | null };

/**
 * Resuelve (o crea) la categoría local de un ítem a partir de sus categorías
 * del proveedor. `null` si el ítem no declara categoría. Crea la categoría
 * `hidden` solo si no existe una local con mismo slug o nombre.
 */
async function resolveLocalCategory(
  client: PoolClient,
  item: BulkImportMirrorItem,
  categoryMeta: Map<string, CategoryMeta>,
  cache: Map<string, string | null>,
  result: ImportAllProviderProductsResult,
): Promise<string | null> {
  const externalId = item.categoryExternalIds[0] ?? null;
  if (externalId === null) return null;
  if (cache.has(externalId)) return cache.get(externalId) ?? null;

  const meta = categoryMeta.get(externalId);
  const name = meta?.name ?? null;
  const slugBase = categorySlugBase(meta?.slug ?? name, `${item.provider}-${externalId}`);
  const slugCandidates = meta?.slug ? [meta.slug, slugBase] : [slugBase];

  let existing: string | null = null;
  for (const slug of new Set(slugCandidates)) {
    existing = await findLocalCategoryForProvider(client, { slug, name });
    if (existing) break;
  }
  if (existing) {
    cache.set(externalId, existing);
    return existing;
  }

  // Nombre de la categoría: el del proveedor o el id externo; nunca inventado.
  const categoryName = name ?? externalId;
  const uniqueSlug = await uniqueCategorySlug(client, slugBase);
  const created = await insertHiddenCategory(client, { name: categoryName, slug: uniqueSlug });
  result.categoriesCreated += 1;
  cache.set(externalId, created);
  return created;
}

/** Input schema por proveedor: Vemper desde las keys reales; ZonaMovie vacío (AC-VAL-4). */
function inputSchemaFor(item: BulkImportMirrorItem): unknown {
  if (item.provider === "zonamovie") return [];
  const parsed = parseInputSchema(buildInputSchemaFromProviderFields(item.additionalFields));
  return parsed.ok ? parsed.fields : [];
}

/** Lee `raw.product.<key>` sin inventar: string o `null`. */
function readRawString(raw: Record<string, unknown> | null, path: [string, string]): string | null {
  const outer = raw?.[path[0]];
  if (typeof outer !== "object" || outer === null) return null;
  const value = (outer as Record<string, unknown>)[path[1]];
  return typeof value === "string" && value.length > 0 ? value : null;
}

function slugify(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 100);
}
