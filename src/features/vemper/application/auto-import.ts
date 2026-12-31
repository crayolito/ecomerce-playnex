import type { PoolClient } from "pg";
import { parseInputSchema } from "../../product-detail/lib/input-schema";
import { buildInputSchemaFromProviderFields } from "../domain/input-schema-from-provider";
import type { ProviderVariantUpsert } from "../data/provider-variants";
import {
  findImportedProductId,
  insertImportedProduct,
  insertImportedVariant,
  loadImportMarginPct,
  uniqueProductSlug,
  uniqueProductTitle,
} from "../data/provider-import";

/**
 * Auto-import de ítems nuevos (AC-CAT-5, decisión D-2).
 *
 * - El **primer sync ok** es el baseline: no crea productos.
 * - Cada ID que aparece en un sync posterior y es `valid` se crea **oculto** y
 *   con `is_new`; nunca se publica desde acá.
 * - Idempotente por `(provider, external_price_id)`: el upsert ya deduplica, y
 *   acá sólo entran los IDs que no existían antes de este sync.
 * - El título/descripción/instrucciones se copian una sola vez; las imágenes
 *   no se suben (requiere Cloudinary, fuera del sync).
 */
export type AutoImportResult = {
  products: number;
  variants: number;
};

export async function autoImportNewVariants(
  connection: PoolClient,
  input: {
    provider: string;
    rows: ProviderVariantUpsert[];
    /** IDs que ya estaban en el espejo antes del upsert de este sync. */
    existingExternalPriceIds: Set<string>;
  },
): Promise<AutoImportResult> {
  const fresh = input.rows.filter(
    (row) => row.validationStatus === "valid" && !input.existingExternalPriceIds.has(row.externalPriceId),
  );
  if (fresh.length === 0) return { products: 0, variants: 0 };

  const marginPct = await loadImportMarginPct(connection);
  let products = 0;
  let variants = 0;
  const productByGroup = new Map<string, string>();

  for (const row of fresh) {
    // Un producto del proveedor puede traer varios precios (Central One/Hexz: un producto,
    // N `price_id`): todos comparten el mismo producto local (AC-CRUCE-1). Sin
    // `external_product_id` (ZonaMovie) cada plan es su propio producto.
    const groupKey = row.externalProductId ?? `price:${row.externalPriceId}`;
    let productId = productByGroup.get(groupKey) ?? null;
    if (productId === null) {
      productId =
        row.externalProductId === null
          ? null
          : await findImportedProductId(connection, input.provider, row.externalProductId);
      if (productId === null) {
        const title = await uniqueProductTitle(
          connection,
          row.externalTitle ?? row.externalName ?? row.externalPriceId,
        );
        productId = await insertImportedProduct(connection, {
          // Sin admin no hay categoría elegida: el producto nace sin categoría (hidden).
          categoryId: null,
          title,
          slug: await uniqueProductSlug(connection, slugify(title) || `p-${row.externalPriceId}`),
          description: readRawString(row.raw, ["product", "description"]),
          instructions: readRawString(row.raw, ["product", "redeem"]),
          isNew: true,
        });
        products += 1;
      }
      productByGroup.set(groupKey, productId);
    }
    await insertImportedVariant(connection, {
      productId,
      name: row.externalName ?? row.externalTitle ?? row.externalPriceId,
      providerVariantId: await providerVariantIdOf(connection, input.provider, row.externalPriceId),
      cost: row.cost,
      inputSchema: inputSchemaFor(input.provider, row),
      marginPct,
    });
    variants += 1;
  }

  return { products, variants };
}

async function providerVariantIdOf(
  db: PoolClient,
  provider: string,
  externalPriceId: string,
): Promise<string> {
  const result = await db.query<{ id: string }>(
    `SELECT id FROM provider_variants WHERE provider = $1 AND external_price_id = $2`,
    [provider, externalPriceId],
  );
  const id = result.rows[0]?.id;
  if (!id) throw new Error("auto-import: espejo sin fila para el ítem");
  return id;
}

/** Input schema por proveedor: Central One/Hexz desde las keys reales; ZonaMovie vacío (AC-VAL-4). */
function inputSchemaFor(provider: string, row: ProviderVariantUpsert): unknown {
  if (provider === "zonamovie") return [];
  const parsed = parseInputSchema(buildInputSchemaFromProviderFields(row.additionalFields));
  return parsed.ok ? parsed.fields : [];
}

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
