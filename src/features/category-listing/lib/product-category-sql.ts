/**
 * Fragmentos SQL compartidos para visibilidad multi-categoría y portada de categoría.
 * Todos asumen que `products` está aliaseado como `p`. Los únicos fragmentos que se
 * interpolan son placeholders/alias validados, nunca input del usuario.
 *
 * Invariante: un producto con filas en `product_categories` se relaciona con esas
 * categorías. Un producto sin filas (legado puro, sin backfill) cae a `p.category_id`
 * para no romper datos previos a la migración 0046.
 */

const PARAM_PLACEHOLDER_RE = /^\$[0-9]+$/;
const ALIAS_RE = /^[a-z_][a-z0-9_]*$/;

function assertParamPlaceholder(param: string): string {
  if (!PARAM_PLACEHOLDER_RE.test(param)) {
    throw new Error(`placeholder SQL inválido: ${param}`);
  }
  return param;
}

function assertAlias(alias: string): string {
  if (!ALIAS_RE.test(alias)) {
    throw new Error(`alias SQL inválido: ${alias}`);
  }
  return alias;
}

/** Producto vivo (no borrado y activo). */
export const PRODUCT_LIVE_SQL = "p.deleted_at IS NULL AND p.status = 'active'";

/**
 * Visible en storefront: sin vínculos y `category_id` nulo, o con al menos un
 * vínculo a categoría activa no borrada. Un producto con vínculos pero sin ninguno
 * activo queda oculto aunque su categoría legada siga activa.
 */
export const PRODUCT_VISIBILITY_SQL = `(
  (
    NOT EXISTS (SELECT 1 FROM product_categories pc_vis WHERE pc_vis.product_id = p.id)
    AND (
      p.category_id IS NULL
      OR EXISTS (
        SELECT 1 FROM categories cat_vis_legacy
        WHERE cat_vis_legacy.id = p.category_id
          AND cat_vis_legacy.deleted_at IS NULL
          AND cat_vis_legacy.status = 'active'
      )
    )
  )
  OR EXISTS (
    SELECT 1 FROM product_categories pc_vis
    JOIN categories cat_vis_link ON cat_vis_link.id = pc_vis.category_id
    WHERE pc_vis.product_id = p.id
      AND cat_vis_link.deleted_at IS NULL
      AND cat_vis_link.status = 'active'
  )
)`;

export const PRODUCT_VISIBLE_SQL = `((${PRODUCT_LIVE_SQL}) AND (${PRODUCT_VISIBILITY_SQL}))`;

/** Ids de las categorías activas asignadas al producto (para relacionados). */
export const PRODUCT_ACTIVE_CATEGORY_IDS_SQL = `COALESCE((
  SELECT array_agg(DISTINCT cat_ids.id::text)
  FROM (
    SELECT pc_ids.category_id
    FROM product_categories pc_ids
    WHERE pc_ids.product_id = p.id
    UNION ALL
    SELECT p.category_id
    WHERE p.category_id IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM product_categories pc_ids_any WHERE pc_ids_any.product_id = p.id)
  ) product_links
  JOIN categories cat_ids ON cat_ids.id = product_links.category_id
  WHERE cat_ids.deleted_at IS NULL AND cat_ids.status = 'active'
), '{}'::text[])`;

/**
 * Filtro por slug de categoría: existe vínculo activo con ese slug, o (sin vínculos)
 * la categoría legada coincide. `param` debe ser un placeholder `$N`.
 */
export function productCategorySlugCondition(param: string): string {
  const placeholder = assertParamPlaceholder(param);
  return `(
    EXISTS (
      SELECT 1 FROM product_categories pc_slug
      JOIN categories cat_slug ON cat_slug.id = pc_slug.category_id
      WHERE pc_slug.product_id = p.id
        AND cat_slug.slug = ${placeholder}::text
        AND cat_slug.deleted_at IS NULL
        AND cat_slug.status = 'active'
    )
    OR (
      NOT EXISTS (SELECT 1 FROM product_categories pc_slug_any WHERE pc_slug_any.product_id = p.id)
      AND EXISTS (
        SELECT 1 FROM categories cat_slug_legacy
        WHERE cat_slug_legacy.id = p.category_id
          AND cat_slug_legacy.slug = ${placeholder}::text
          AND cat_slug_legacy.deleted_at IS NULL
          AND cat_slug_legacy.status = 'active'
      )
    )
  )`;
}

/**
 * Pertenece a alguna categoría activa del arreglo `uuid[]` del placeholder `$N`.
 * Se usa en productos relacionados.
 */
export function productInCategoryIdsCondition(param: string): string {
  const placeholder = assertParamPlaceholder(param);
  return `(
    EXISTS (
      SELECT 1 FROM product_categories pc_in
      JOIN categories cat_in ON cat_in.id = pc_in.category_id
      WHERE pc_in.product_id = p.id
        AND pc_in.category_id = ANY(${placeholder}::uuid[])
        AND cat_in.deleted_at IS NULL
        AND cat_in.status = 'active'
    )
    OR (
      NOT EXISTS (SELECT 1 FROM product_categories pc_in_any WHERE pc_in_any.product_id = p.id)
      AND EXISTS (
        SELECT 1 FROM categories cat_in_legacy
        WHERE cat_in_legacy.id = p.category_id
          AND cat_in_legacy.id = ANY(${placeholder}::uuid[])
          AND cat_in_legacy.deleted_at IS NULL
          AND cat_in_legacy.status = 'active'
      )
    )
  )`;
}

/** Pertenencia efectiva a una categoría cuyo alias se pasa (home-operational). */
export function productLinkedToCategoryCondition(categoryAlias: string): string {
  const alias = assertAlias(categoryAlias);
  return `(
    EXISTS (
      SELECT 1 FROM product_categories pc_cat
      WHERE pc_cat.product_id = p.id AND pc_cat.category_id = ${alias}.id
    )
    OR (
      p.category_id = ${alias}.id
      AND NOT EXISTS (SELECT 1 FROM product_categories pc_cat_any WHERE pc_cat_any.product_id = p.id)
    )
  )`;
}

/**
 * Categoría de display/portada: `cover_category_id` si apunta a una categoría viva
 * asignada; si no, la primera categoría viva asignada con `image_url`; si no, la
 * primera viva asignada por `position` (con fallback legado `p.category_id` sin vínculos).
 * Expone `id, name, slug, image_url, status, deleted_at`.
 */
export function coverCategoryLateralJoinSql(alias = "cover_cat"): string {
  const safeAlias = assertAlias(alias);
  return `LEFT JOIN LATERAL (
    SELECT cat_disp.id, cat_disp.name, cat_disp.slug, cat_disp.image_url,
           cat_disp.status, cat_disp.deleted_at
    FROM categories cat_disp
    JOIN (
      SELECT pc_link.category_id, pc_link.position
      FROM product_categories pc_link
      WHERE pc_link.product_id = p.id
      UNION ALL
      SELECT p.category_id, 0 AS position
      WHERE p.category_id IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM product_categories pc_any WHERE pc_any.product_id = p.id)
    ) link_disp ON link_disp.category_id = cat_disp.id
    WHERE cat_disp.deleted_at IS NULL AND cat_disp.status = 'active'
    ORDER BY
      (cat_disp.id = p.cover_category_id) DESC NULLS LAST,
      (cat_disp.image_url IS NOT NULL AND btrim(cat_disp.image_url) <> '') DESC,
      link_disp.position ASC,
      cat_disp.id ASC
    LIMIT 1
  ) ${safeAlias} ON true`;
}

export const COVER_CATEGORY_LATERAL = coverCategoryLateralJoinSql();

/**
 * URL de la imagen de portada del producto: `categories.image_url` de la categoría
 * de portada si la tiene; si no, la de la primera categoría viva asignada con
 * imagen; si ninguna, `NULL` (el llamador cae al fallback legado de `product_images`).
 */
export const PRODUCT_COVER_IMAGE_URL_SQL = `(
  SELECT cat_img.image_url
  FROM (
    SELECT pc_img.category_id, pc_img.position
    FROM product_categories pc_img
    WHERE pc_img.product_id = p.id
    UNION ALL
    SELECT p.category_id, 0 AS position
    WHERE p.category_id IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM product_categories pc_img_any WHERE pc_img_any.product_id = p.id)
  ) link_img
  JOIN categories cat_img ON cat_img.id = link_img.category_id
  WHERE cat_img.deleted_at IS NULL
    AND cat_img.status = 'active'
    AND cat_img.image_url IS NOT NULL
    AND btrim(cat_img.image_url) <> ''
  ORDER BY (cat_img.id = p.cover_category_id) DESC NULLS LAST,
           link_img.position ASC,
           cat_img.id ASC
  LIMIT 1
)`;
