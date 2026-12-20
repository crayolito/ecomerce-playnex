import "server-only";
import type { Pool, PoolClient } from "pg";

/**
 * Lecturas/escrituras de unidades y variantes con stock propio (specs/admin U3).
 *
 * Nunca selecciona `payload_enc` ni `content_hash` en claro: esos valores solo
 * existen para deduplicar dentro de la importación (AC-INV-10, D13).
 */

type DB = Pick<Pool, "query">;

export const STOCK_UNIT_STATUSES = ["available", "reserved", "delivered", "void"] as const;
export type StockUnitStatus = (typeof STOCK_UNIT_STATUSES)[number];
export type ManualFulfillmentType = "account_pool" | "code_pool" | "manual_topup" | null;

export type StockVariantRow = {
  variantId: string;
  productTitle: string;
  variantName: string;
  available: number;
  reserved: number;
  delivered: number;
  void: number;
  lowStockThreshold: number;
  /** `position` del catálogo: parte de la clave de paginación (position, id). */
  position: number;
};

export type StockUnitRow = {
  id: string;
  variantId: string;
  status: StockUnitStatus;
  createdAt: string;
  deliveredAt: string | null;
  voidReason: string | null;
  batchId: string | null;
};

export type StockVariantCursor = { position: number; id: string };

/** Conteos por variante en una sola pasada (design §6.1). */
const COUNTS_CTE = `WITH counts AS (
  SELECT variant_id,
         count(*) FILTER (WHERE status = 'available')::int AS available,
         count(*) FILTER (WHERE status = 'reserved')::int  AS reserved,
         count(*) FILTER (WHERE status = 'delivered')::int AS delivered,
         count(*) FILTER (WHERE status = 'void')::int      AS void
    FROM stock_units
   GROUP BY variant_id
)`;

type VariantDbRow = {
  variant_id: string;
  product_title: string;
  variant_name: string;
  available: number;
  reserved: number;
  delivered: number;
  void: number;
  low_stock_threshold: number;
  position: number;
};

function toVariantRow(row: VariantDbRow): StockVariantRow {
  return {
    variantId: row.variant_id,
    productTitle: row.product_title,
    variantName: row.variant_name,
    available: row.available,
    reserved: row.reserved,
    delivered: row.delivered,
    void: row.void,
    lowStockThreshold: row.low_stock_threshold,
    position: row.position,
  };
}

/**
 * Variantes `own_stock` activas con sus conteos y el umbral de BD.
 * Keyset `(position, id)` para paginar sin saltos; el umbral sale de
 * `store_settings`, nunca de una constante de mock (AC-INV-11).
 */
export async function readInventoryVariants(
  db: DB,
  input: { cursor?: StockVariantCursor; limit: number; q?: string },
): Promise<{ items: StockVariantRow[]; nextCursor: StockVariantCursor | null }> {
  const params: unknown[] = [];
  let keyset = "";
  let search = "";
  // `strpos` en vez de `ILIKE '%…%'`: el `%`/`_` del usuario no es wildcard.
  if (input.q) {
    params.push(input.q);
    search = ` AND (strpos(lower(p.title), lower($${params.length})) > 0
                 OR strpos(lower(v.name), lower($${params.length})) > 0)`;
  }
  if (input.cursor) {
    params.push(input.cursor.position, input.cursor.id);
    keyset = ` AND (v.position, v.id) > ($${params.length - 1}::int, $${params.length}::uuid)`;
  }
  params.push(input.limit + 1);

  const result = await db.query<VariantDbRow>(
    `${COUNTS_CTE}
     SELECT v.id::text AS variant_id,
            p.title AS product_title,
            v.name AS variant_name,
            COALESCE(c.available, 0) AS available,
            COALESCE(c.reserved, 0)  AS reserved,
            COALESCE(c.delivered, 0) AS delivered,
            COALESCE(c.void, 0)      AS void,
            s.low_stock_threshold,
            v.position
       FROM product_variants v
       JOIN products p ON p.id = v.product_id
       CROSS JOIN store_settings s
       LEFT JOIN counts c ON c.variant_id = v.id
      WHERE v.fulfillment_type = 'own_stock'
        AND v.deleted_at IS NULL
        AND p.deleted_at IS NULL${search}${keyset}
      ORDER BY v.position ASC, v.id ASC
      LIMIT $${params.length}`,
    params,
  );

  const hasMore = result.rows.length > input.limit;
  const page = hasMore ? result.rows.slice(0, input.limit) : result.rows;
  const last = page[page.length - 1];
  return {
    items: page.map(toVariantRow),
    nextCursor: hasMore && last ? { position: last.position, id: last.variant_id } : null,
  };
}

/**
 * Opciones del selector de importación: el catálogo completo de `own_stock`,
 * no la página que el admin tenga cargada en pantalla.
 */
export async function readInventoryVariantOptions(
  db: DB,
  input: { limit: number },
): Promise<
  Array<{
    variantId: string;
    productTitle: string;
    variantName: string;
    manualFulfillmentType: ManualFulfillmentType;
  }>
> {
  const result = await db.query<{
    variant_id: string;
    product_title: string;
    variant_name: string;
    manual_fulfillment_type: ManualFulfillmentType;
  }>(
    `SELECT v.id::text AS variant_id,
            p.title AS product_title,
            v.name AS variant_name,
            p.manual_fulfillment_type
       FROM product_variants v
       JOIN products p ON p.id = v.product_id
      WHERE v.fulfillment_type = 'own_stock'
        AND v.deleted_at IS NULL
        AND p.deleted_at IS NULL
      ORDER BY p.title ASC, v.position ASC, v.id ASC
      LIMIT $1`,
    [input.limit],
  );
  return result.rows.map((row) => ({
    variantId: row.variant_id,
    productTitle: row.product_title,
    variantName: row.variant_name,
    manualFulfillmentType: row.manual_fulfillment_type,
  }));
}

/**
 * Una variante apta para importar/anular: existe, es `own_stock` y no está
 * borrada (ni ella ni su producto). `null` ⇒ `STOCK_VARIANT_NOT_OWN_STOCK`.
 */
export async function readImportableVariant(
  db: DB | PoolClient,
  variantId: string,
): Promise<{ variantId: string; manualFulfillmentType: ManualFulfillmentType } | null> {
  const result = await db.query<{
    id: string;
    manual_fulfillment_type: ManualFulfillmentType;
  }>(
    `SELECT v.id::text AS id, p.manual_fulfillment_type
       FROM product_variants v
       JOIN products p ON p.id = v.product_id
      WHERE v.id = $1::uuid
        AND v.fulfillment_type = 'own_stock'
        AND v.deleted_at IS NULL
        AND p.deleted_at IS NULL`,
    [variantId],
  );
  const row = result.rows[0];
  return row
    ? { variantId: row.id, manualFulfillmentType: row.manual_fulfillment_type }
    : null;
}

/** Unidades de una variante sin contenido ni hash (AC-INV-10). */
export async function readStockUnits(
  db: DB,
  variantId: string,
  input: { limit: number },
): Promise<StockUnitRow[]> {
  const result = await db.query<{
    id: string;
    variant_id: string;
    status: StockUnitStatus;
    created_at: string;
    delivered_at: string | null;
    void_reason: string | null;
    batch_id: string | null;
  }>(
    `SELECT id::text AS id,
            variant_id::text AS variant_id,
            status,
            created_at::text AS created_at,
            delivered_at::text AS delivered_at,
            void_reason,
            batch_id::text AS batch_id
       FROM stock_units
      WHERE variant_id = $1::uuid
      ORDER BY created_at DESC, id DESC
      LIMIT $2`,
    [variantId, input.limit],
  );
  return result.rows.map((row) => ({
    id: row.id,
    variantId: row.variant_id,
    status: row.status,
    createdAt: row.created_at,
    deliveredAt: row.delivered_at,
    voidReason: row.void_reason,
    batchId: row.batch_id,
  }));
}

/** Hashes ya presentes para la variante; compara en hex para no castear `bytea[]`. */
export async function readExistingContentHashes(
  client: PoolClient,
  variantId: string,
  hashesHex: string[],
): Promise<Set<string>> {
  if (hashesHex.length === 0) return new Set();
  const result = await client.query<{ hash: string }>(
    `SELECT encode(content_hash, 'hex') AS hash
       FROM stock_units
      WHERE variant_id = $1::uuid
        AND encode(content_hash, 'hex') = ANY($2::text[])`,
    [variantId, hashesHex],
  );
  return new Set(result.rows.map((row) => row.hash));
}

export type UnitInsert = { contentHash: Buffer; payloadEnc: Buffer };

/**
 * Inserta unidades en chunks ≤ 200 con `ON CONFLICT (variant_id, content_hash)
 * DO NOTHING` (AC-INV-7). Devuelve los hashes realmente insertados: los que no
 * vuelven en `RETURNING` son duplicados (incluida una carrera con otra réplica).
 */
export async function insertStockUnits(
  client: PoolClient,
  input: { variantId: string; batchId: string; units: UnitInsert[]; chunkSize?: number },
): Promise<Set<string>> {
  const chunkSize = input.chunkSize ?? 200;
  const inserted = new Set<string>();
  for (let start = 0; start < input.units.length; start += chunkSize) {
    const chunk = input.units.slice(start, start + chunkSize);
    const params: unknown[] = [input.variantId, input.batchId];
    const values = chunk.map((unit) => {
      params.push(unit.payloadEnc, unit.contentHash);
      const enc = `$${params.length - 1}`;
      const hash = `$${params.length}`;
      return `($1::uuid, $2::uuid, ${enc}::bytea, ${hash}::bytea)`;
    });
    const result = await client.query<{ hash: string }>(
      `INSERT INTO stock_units (variant_id, batch_id, payload_enc, content_hash)
       VALUES ${values.join(", ")}
       ON CONFLICT (variant_id, content_hash) DO NOTHING
       RETURNING encode(content_hash, 'hex') AS hash`,
      params,
    );
    for (const row of result.rows) inserted.add(row.hash);
  }
  return inserted;
}

/** Solo `available` puede anularse (ck_stock_status_link exige `order_item_id` NULL). */
export async function voidAvailableUnit(
  client: PoolClient,
  unitId: string,
  reason: string,
): Promise<{ id: string; variantId: string } | null> {
  const result = await client.query<{ id: string; variant_id: string }>(
    `UPDATE stock_units
        SET status = 'void', void_reason = $2
      WHERE id = $1::uuid AND status = 'available'
      RETURNING id::text AS id, variant_id::text AS variant_id`,
    [unitId, reason],
  );
  const row = result.rows[0];
  return row ? { id: row.id, variantId: row.variant_id } : null;
}

/** Estado actual para distinguir 404 (no existe) de 409 (no anulable). */
export async function readUnitStatus(
  client: PoolClient,
  unitId: string,
): Promise<StockUnitStatus | null> {
  const result = await dbStatus(client, unitId);
  return result;
}

async function dbStatus(client: PoolClient, unitId: string): Promise<StockUnitStatus | null> {
  const result = await client.query<{ status: StockUnitStatus }>(
    `SELECT status FROM stock_units WHERE id = $1::uuid`,
    [unitId],
  );
  return result.rows[0]?.status ?? null;
}
