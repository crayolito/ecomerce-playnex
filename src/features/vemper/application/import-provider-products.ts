import { z } from "zod";
import type { PoolClient } from "pg";
import { BusinessError } from "../../../lib/errors/problem";
import {
  CATEGORY_NOT_FOUND,
  PROVIDER_ACCOUNT_NOT_FOUND,
  PROVIDER_PRODUCT_INVALID,
} from "../../../lib/errors/codes";
import { parseInputSchema } from "../../product-detail/lib/input-schema";
import { buildInputSchemaFromProviderFields } from "../domain/input-schema-from-provider";
import { runAdminMutation, type ActionResult, type AdminDeps } from "../../admin/data";
import type { MutationOutcome } from "../../admin/data/admin-mutation";
import { getProviderAccount } from "../data/provider-accounts";
import {
  findImportedProductId,
  insertImportedProduct,
  insertImportedVariant,
  loadImportableVariants,
  loadImportMarginPct,
  uniqueProductSlug,
  uniqueProductTitle,
  type ImportableMirrorVariant,
} from "../data/provider-import";
import { associateProviderProductImages } from "../data/provider-images";

/**
 * Import de una selección del espejo al catálogo local (AC-CAT-3/4, AC-VAL-3).
 *
 * - El servidor **relee** cada `external_price_id` del espejo: el cliente elige
 *   ids, nunca títulos, precios ni estados.
 * - Cada ítem corre en su propio SAVEPOINT: un error no aborta el resto.
 * - Nace `hidden` y con `is_new`; publicar es otra acción (AC-CAT-4).
 * - Ítem inválido, ausente o ya vinculado ⇒ se omite con motivo, no rompe el lote.
 */

const providerId = z.string().regex(/^[a-z][a-z0-9_]{1,31}$/, "proveedor inválido");

export const providerImportSchema = z.strictObject({
  provider: providerId,
  /** Categoría local: obligatoria al importar (AC-CAT-3). */
  categoryId: z.string().uuid(),
  /** IDs únicos del proveedor (ítem comprable de Central One/Hexz / plan `id` de ZonaMovie). */
  externalPriceIds: z.array(z.string().trim().min(1).max(120)).min(1).max(200),
});

export type ProviderImportResult = {
  provider: string;
  imported: Array<{ externalPriceId: string; productId: string; variantId: string }>;
  skipped: Array<{ externalPriceId: string; reason: string }>;
};

export async function importProviderProducts(
  deps: AdminDeps,
  raw: unknown,
): Promise<ActionResult<ProviderImportResult>> {
  return runAdminMutation(deps, raw, {
    action: "provider.products.import",
    entityType: "provider",
    invalidate: "price",
    schema: providerImportSchema,
    mutate: async (client, input): Promise<MutationOutcome<ProviderImportResult>> => {
      const account = await getProviderAccount(client, input.provider);
      if (!account) throw new BusinessError(PROVIDER_ACCOUNT_NOT_FOUND);
      if (!account.enabled) throw new BusinessError(PROVIDER_ACCOUNT_NOT_FOUND);

      const category = await client.query(`SELECT 1 FROM categories WHERE id = $1 AND deleted_at IS NULL`, [
        input.categoryId,
      ]);
      if (category.rowCount === 0) throw new BusinessError(CATEGORY_NOT_FOUND);

      const mirror = await loadImportableVariants(client, input.provider, input.externalPriceIds);
      const byId = new Map(mirror.map((row) => [row.externalPriceId, row]));
      const marginPct = await loadImportMarginPct(client);

      const result: ProviderImportResult = { provider: input.provider, imported: [], skipped: [] };
      const importedProviderVariantIds: string[] = [];
      for (const externalPriceId of input.externalPriceIds) {
        const row = byId.get(externalPriceId);
        const skipReason = row ? skipReasonFor(row) : "NOT_FOUND";
        if (!row || skipReason) {
          result.skipped.push({ externalPriceId, reason: skipReason ?? "NOT_FOUND" });
          continue;
        }
        // TX por ítem: el fallo de uno no tumba los demás (AC-CAT-3).
        await client.query("SAVEPOINT provider_import_item");
        try {
          const created = await importOne(client, {
            provider: input.provider,
            categoryId: input.categoryId,
            marginPct,
            row,
          });
          await client.query("RELEASE SAVEPOINT provider_import_item");
          result.imported.push({ externalPriceId, ...created });
          importedProviderVariantIds.push(row.id);
        } catch (error) {
          await client.query("ROLLBACK TO SAVEPOINT provider_import_item");
          result.skipped.push({ externalPriceId, reason: reasonOf(error) });
        }
      }
      await associateProviderProductImages(client, input.provider, importedProviderVariantIds);

      return {
        entityId: input.provider,
        before: null,
        after: { imported: result.imported.length, skipped: result.skipped.length },
        data: result,
      };
    },
  });
}

type ImportOneInput = {
  provider: string;
  categoryId: string;
  marginPct: string;
  row: ImportableMirrorVariant;
};

async function importOne(
  client: PoolClient,
  input: ImportOneInput,
): Promise<{ productId: string; variantId: string }> {
  const { row } = input;
  let productId =
    row.externalProductId === null
      ? null
      : await findImportedProductId(client, input.provider, row.externalProductId);

  if (productId === null) {
    const title = await uniqueProductTitle(
      client,
      row.externalTitle ?? row.externalName ?? row.externalPriceId,
    );
    const description = readRawString(row.raw, ["product", "description"]);
    const instructions = readRawString(row.raw, ["product", "redeem"]);
    productId = await insertImportedProduct(client, {
      categoryId: input.categoryId,
      title,
      slug: await uniqueProductSlug(client, slugify(title) || `p-${row.externalPriceId}`),
      description,
      instructions,
      isNew: true,
    });
  }

  const variantId = await insertImportedVariant(client, {
    productId,
    name: row.externalName ?? row.externalTitle ?? row.externalPriceId,
    providerVariantId: row.id,
    cost: row.cost,
    inputSchema: inputSchemaFor(row),
    marginPct: input.marginPct,
  });
  return { productId, variantId };
}

/** Motivo estable por el que un ítem del espejo no se puede importar (AC-VAL-3). */
function skipReasonFor(row: ImportableMirrorVariant): string | null {
  if (row.validationStatus === "invalid") return "INVALID";
  if (row.validationStatus === "pending") return "NOT_VALIDATED";
  if (!row.isActive) return "INACTIVE";
  if (row.missingSince !== null) return "MISSING";
  if (row.linkedVariants > 0) return "ALREADY_LINKED";
  return null;
}

/** Input schema por proveedor: Central One/Hexz desde las keys reales; ZonaMovie vacío (AC-VAL-4). */
function inputSchemaFor(row: ImportableMirrorVariant): unknown {
  if (row.provider === "zonamovie") return [];
  const parsed = parseInputSchema(buildInputSchemaFromProviderFields(row.additionalFields));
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

/** Sólo los motivos que la UI puede mostrar: nunca `error.message` del driver. */
function reasonOf(error: unknown): string {
  if (error instanceof BusinessError && error.code === PROVIDER_PRODUCT_INVALID) return "INVALID";
  return "IMPORT_FAILED";
}
