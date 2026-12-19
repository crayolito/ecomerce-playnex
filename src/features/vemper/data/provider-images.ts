import type { Queryable } from "../../entrega";

export type ProviderImageKey = "square" | "rectangular" | "smallSquare";

export type ProviderImageCandidate = {
  externalProductId: string;
  imageKey: ProviderImageKey;
  sourceUrl: string;
};

export type ProviderImageAsset = {
  imageHash: string;
  imagePublicId: string;
  version: number | null;
  width: number | null;
  height: number | null;
  format: string | null;
};

export type ProviderImageResult = {
  candidate: ProviderImageCandidate;
  imageHash: string | null;
  asset: ProviderImageAsset | null;
};

export async function listPendingProviderImages(
  db: Queryable,
  provider: string,
  limit: number,
): Promise<ProviderImageCandidate[]> {
  const result = await db.query<{
    external_product_id: string;
    image_key: ProviderImageKey;
    source_url: string;
  }>(
    `WITH provider_products AS (
       SELECT DISTINCT ON (pv.external_product_id)
              pv.external_product_id,
              pv.raw #> '{product,images}' AS images
         FROM provider_variants pv
        WHERE pv.provider = $1
          AND pv.external_product_id IS NOT NULL
          AND jsonb_typeof(pv.raw #> '{product,images}') = 'object'
        ORDER BY pv.external_product_id, pv.external_price_id
     ),
     image_sources AS (
       SELECT p.external_product_id,
              slot.image_key,
              CASE
                WHEN slot.raw_url LIKE 'https://%' THEN slot.raw_url
                WHEN slot.raw_url LIKE 'http://%' THEN 'https://' || substr(slot.raw_url, 8)
                ELSE NULL
              END AS source_url
         FROM provider_products p
         CROSS JOIN LATERAL (VALUES
           ('square'::text, nullif(btrim(p.images->>'square'), '')),
           ('rectangular'::text, nullif(btrim(p.images->>'rectangular'), '')),
           ('smallSquare'::text, nullif(btrim(p.images->>'smallSquare'), ''))
         ) AS slot(image_key, raw_url)
     )
     SELECT source.external_product_id, source.image_key, source.source_url
       FROM image_sources source
       LEFT JOIN provider_product_images stored
         ON stored.provider = $1
        AND stored.external_product_id = source.external_product_id
        AND stored.image_key = source.image_key
      WHERE source.source_url IS NOT NULL
        AND (
          stored.id IS NULL
          OR stored.source_url IS DISTINCT FROM source.source_url
          OR (
            stored.image_public_id IS NULL
            AND (stored.retry_after IS NULL OR stored.retry_after <= now())
          )
        )
      ORDER BY stored.last_attempt_at NULLS FIRST,
               source.external_product_id,
               CASE source.image_key
                 WHEN 'square' THEN 1
                 WHEN 'rectangular' THEN 2
                 ELSE 3
               END
      LIMIT $2`,
    [provider, limit],
  );
  return result.rows.map((row) => ({
    externalProductId: row.external_product_id,
    imageKey: row.image_key,
    sourceUrl: row.source_url,
  }));
}

export async function markProviderImageAttempts(
  db: Queryable,
  provider: string,
  candidates: ProviderImageCandidate[],
): Promise<void> {
  if (candidates.length === 0) return;
  await db.query(
    `INSERT INTO provider_product_images AS stored
       (provider, external_product_id, image_key, source_url, last_attempt_at, retry_after, last_error)
     SELECT $1, source.external_product_id, source.image_key, source.source_url,
            now(), now() + interval '15 minutes', NULL
       FROM jsonb_to_recordset($2::jsonb) AS source(
         external_product_id text, image_key text, source_url text)
     ON CONFLICT (provider, external_product_id, image_key) DO UPDATE SET
       source_url = EXCLUDED.source_url,
       image_hash = CASE WHEN stored.source_url IS DISTINCT FROM EXCLUDED.source_url THEN NULL ELSE stored.image_hash END,
       image_public_id = CASE WHEN stored.source_url IS DISTINCT FROM EXCLUDED.source_url THEN NULL ELSE stored.image_public_id END,
       version = CASE WHEN stored.source_url IS DISTINCT FROM EXCLUDED.source_url THEN NULL ELSE stored.version END,
       width = CASE WHEN stored.source_url IS DISTINCT FROM EXCLUDED.source_url THEN NULL ELSE stored.width END,
       height = CASE WHEN stored.source_url IS DISTINCT FROM EXCLUDED.source_url THEN NULL ELSE stored.height END,
       format = CASE WHEN stored.source_url IS DISTINCT FROM EXCLUDED.source_url THEN NULL ELSE stored.format END,
       last_attempt_at = now(),
       retry_after = now() + interval '15 minutes',
       last_error = NULL,
       updated_at = now()`,
    [
      provider,
      JSON.stringify(candidates.map((candidate) => ({
        external_product_id: candidate.externalProductId,
        image_key: candidate.imageKey,
        source_url: candidate.sourceUrl,
      }))),
    ],
  );
  await db.query(
    `UPDATE provider_variants variant
        SET image_hash = image.image_hash,
            image_public_id = image.image_public_id
       FROM provider_product_images image
      WHERE image.provider = $1
        AND image.external_product_id = variant.external_product_id
        AND image.image_public_id IS NOT NULL
        AND image.image_key = CASE
          WHEN variant.raw #>> '{product,images,square}' LIKE 'https://%'
            OR variant.raw #>> '{product,images,square}' LIKE 'http://%' THEN 'square'
          WHEN variant.raw #>> '{product,images,rectangular}' LIKE 'https://%'
            OR variant.raw #>> '{product,images,rectangular}' LIKE 'http://%' THEN 'rectangular'
          WHEN variant.raw #>> '{product,images,smallSquare}' LIKE 'https://%'
            OR variant.raw #>> '{product,images,smallSquare}' LIKE 'http://%' THEN 'smallSquare'
          ELSE NULL
        END
        AND (
          variant.image_hash IS DISTINCT FROM image.image_hash
          OR variant.image_public_id IS DISTINCT FROM image.image_public_id
        )`,
    [provider],
  );
}

export async function loadKnownProviderImageAssets(
  db: Queryable,
  provider: string,
  hashes: string[],
): Promise<Map<string, ProviderImageAsset>> {
  if (hashes.length === 0) return new Map();
  const result = await db.query<{
    image_hash: string;
    image_public_id: string;
    version: number | null;
    width: number | null;
    height: number | null;
    format: string | null;
  }>(
    `SELECT image_hash, image_public_id, version, width, height, format
       FROM provider_product_images
      WHERE provider = $1
        AND image_hash = ANY($2::text[])
        AND image_public_id IS NOT NULL
     UNION ALL
     SELECT image_hash, image_public_id, NULL::integer, NULL::integer, NULL::integer, NULL::text
       FROM provider_variants
      WHERE provider = $1
        AND image_hash = ANY($2::text[])
        AND image_public_id IS NOT NULL`,
    [provider, hashes],
  );
  const known = new Map<string, ProviderImageAsset>();
  for (const row of result.rows) {
    if (!known.has(row.image_hash)) {
      known.set(row.image_hash, {
        imageHash: row.image_hash,
        imagePublicId: row.image_public_id,
        version: row.version,
        width: row.width,
        height: row.height,
        format: row.format,
      });
    }
  }
  return known;
}

export async function persistProviderImageResults(
  db: Queryable,
  provider: string,
  results: ProviderImageResult[],
): Promise<void> {
  if (results.length === 0) return;
  await db.query(
    `UPDATE provider_product_images AS stored
        SET image_hash = result.image_hash,
            image_public_id = result.image_public_id,
            version = result.version,
            width = result.width,
            height = result.height,
            format = result.format,
            retry_after = CASE WHEN result.image_public_id IS NULL THEN now() + interval '15 minutes' ELSE NULL END,
            last_error = CASE WHEN result.image_public_id IS NULL THEN 'provider_image_processing_failed' ELSE NULL END,
            updated_at = now()
       FROM jsonb_to_recordset($2::jsonb) AS result(
         external_product_id text, image_key text, image_hash text,
         image_public_id text, version integer, width integer, height integer,
         format text)
      WHERE stored.provider = $1
        AND stored.external_product_id = result.external_product_id
        AND stored.image_key = result.image_key`,
    [
      provider,
      JSON.stringify(results.map((result) => ({
        external_product_id: result.candidate.externalProductId,
        image_key: result.candidate.imageKey,
        image_hash: result.imageHash,
        image_public_id: result.asset?.imagePublicId ?? null,
        version: result.asset?.version ?? null,
        width: result.asset?.width ?? null,
        height: result.asset?.height ?? null,
        format: result.asset?.format ?? null,
      }))),
    ],
  );
}

/**
 * Links persisted provider assets to imported products. An optional set of
 * provider variant ids limits this to a just-imported batch.
 */
export async function associateProviderProductImages(
  db: Queryable,
  provider: string,
  variantIds: string[] | null = null,
): Promise<number> {
  if (variantIds?.length === 0) return 0;
  const result = await db.query(
    `WITH image_products AS (
       SELECT DISTINCT product.id AS product_id,
              image.id AS provider_product_image_id,
              image.image_public_id AS public_id,
              image.version,
              image.width,
              image.height,
              image.format
         FROM provider_product_images image
         JOIN provider_variants mirror
           ON mirror.provider = image.provider
          AND mirror.external_product_id = image.external_product_id
         JOIN product_variants variant
           ON variant.provider_variant_id = mirror.id
          AND variant.deleted_at IS NULL
         JOIN products product
           ON product.id = variant.product_id
          AND product.deleted_at IS NULL
        WHERE image.provider = $1
          AND image.image_public_id IS NOT NULL
          AND ($2::uuid[] IS NULL OR mirror.id = ANY($2::uuid[]))
     ),
     positioned AS (
       SELECT source.*,
              COALESCE((
                SELECT max(existing.position)
                  FROM product_images existing
                 WHERE existing.product_id = source.product_id
              ), -1)
              + row_number() OVER (
                  PARTITION BY source.product_id
                  ORDER BY source.provider_product_image_id
                ) AS position
         FROM image_products source
     )
     INSERT INTO product_images
       (product_id, public_id, version, width, height, format, is_cover, position, provider_product_image_id)
     SELECT product_id, public_id, version, width, height, format, false, position, provider_product_image_id
       FROM positioned
     ON CONFLICT (product_id, provider_product_image_id)
       WHERE provider_product_image_id IS NOT NULL
     DO UPDATE SET
       public_id = EXCLUDED.public_id,
       version = EXCLUDED.version,
       width = EXCLUDED.width,
       height = EXCLUDED.height,
       format = EXCLUDED.format
     WHERE product_images.public_id IS DISTINCT FROM EXCLUDED.public_id
        OR product_images.version IS DISTINCT FROM EXCLUDED.version
        OR product_images.width IS DISTINCT FROM EXCLUDED.width
        OR product_images.height IS DISTINCT FROM EXCLUDED.height
        OR product_images.format IS DISTINCT FROM EXCLUDED.format`,
    [provider, variantIds],
  );
  return result.rowCount ?? 0;
}
