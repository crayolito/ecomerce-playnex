import { createHash } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import type { z } from "zod";
import {
  MARKUP_KEYS,
  normalizedMarkups,
  type MarkupKey,
  type PriceMarkups,
} from "../../../lib/currency/region-pricing";
import { convertCostToCurrency, loadLatestUsdToBobRate } from "../../product-detail/lib/price-fx";
import {
  CATEGORY_NOT_FOUND,
  CONFIG_MISSING,
  CONTENT_HTML_TOO_LARGE,
  INPUT_SCHEMA_INVALID,
  PRODUCT_NOT_FOUND,
  VALIDATION_FAILED,
  VARIANT_NOT_FOUND,
  VARIANT_POLICY_VIOLATION,
} from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import { buildCoverUrl } from "../../category-listing/lib/cover-url";
import { sanitizeProductDescriptionHtml } from "../../../lib/html/sanitize";
import { htmlToPlainText } from "../../../lib/html/plain-text";
import { parseInputSchema, type InputSchemaFieldV1 } from "../../product-detail/lib/input-schema";
import { AdminValidationError, type AdminActor, type MutationOutcome } from "./admin-mutation";
import { isInternalPoolProductType } from "../../../lib/catalog/buyer-variant";
import { removeHomePromoProductTx } from "./home-write";
import type {
  categoryCreateSchema,
  CostBasePricingInput,
  PricingInput,
  categoryUpdateSchema,
  fxPublishSchema,
  ManualFulfillmentType,
  productCoverSchema,
  productCreateSchema,
  productProviderImagesListSchema,
  productUpdateSchema,
  selectProductProviderImageSchema,
  settingsUpdateSchema,
  variantCreateSchema,
  variantUpdateSchema,
} from "./catalog-schemas";

/**
 * SQL de las mutaciones admin del catálogo. Cada operación corre dentro de la TX del orquestador
 * (que escribe el audit_log). Nombres de columna SIEMPRE de constantes de este archivo, nunca del input.
 */

export const ADMIN_PAGE_SIZE = 20;
const FX_HISTORY_LIMIT = 20;

type Row = Record<string, unknown>;

function emptyUpdate(): never {
  throw new AdminValidationError({ _: ["too_small"] });
}

/** `account_pool`/`code_pool` usan una única variante interna creada junto con el producto. */
function hasSingleAutomaticVariant(manualType: string | null | undefined): boolean {
  return isInternalPoolProductType(manualType);
}

/** SET dinámico solo con columnas de la allowlist y valores ya validados por Zod. */
function buildSet(
  entries: Array<[column: string, value: unknown]>,
  startIndex: number,
): { sql: string; params: unknown[] } {
  const defined = entries.filter(([, value]) => value !== undefined);
  if (defined.length === 0) emptyUpdate();
  return {
    sql: defined.map(([column], i) => `${column} = $${startIndex + i}`).join(", "),
    params: defined.map(([, value]) => value),
  };
}

// ---------------------------------------------------------------------------
// A1 — categorías
// ---------------------------------------------------------------------------

const CATEGORY_COLUMNS =
  "id, name, slug, image_public_id, description, image_url, icon, position, status, is_home_featured, origin_source, origin_provider";

type CategoryCreate = z.output<typeof categoryCreateSchema>;
type CategoryUpdate = z.output<typeof categoryUpdateSchema>;

export async function createCategory(c: PoolClient, input: CategoryCreate): Promise<MutationOutcome<Row>> {
  const result = await c.query<Row>(
    `INSERT INTO categories
       (name, slug, position, status, image_public_id, description, image_url, icon, origin_source, origin_provider)
     VALUES ($1, $2, COALESCE($3, 0), COALESCE($4, 'active'), $5, $6, $7, $8, 'admin', NULL)
     RETURNING ${CATEGORY_COLUMNS}`,
    [
      input.name,
      input.slug,
      input.position ?? null,
      input.status ?? null,
      input.imagePublicId ?? null,
      input.description ?? null,
      input.imageUrl ?? null,
      input.icon,
    ],
  );
  const after = result.rows[0];
  return { entityId: String(after.id), before: null, after, data: after };
}

async function lockCategory(c: PoolClient, id: string): Promise<Row> {
  const result = await c.query<Row>(
    `SELECT ${CATEGORY_COLUMNS} FROM categories WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`,
    [id],
  );
  if (!result.rows[0]) throw new BusinessError(CATEGORY_NOT_FOUND);
  return result.rows[0];
}

export async function updateCategory(c: PoolClient, input: CategoryUpdate): Promise<MutationOutcome<Row>> {
  const before = await lockCategory(c, input.id);
  const set = buildSet(
    [
      ["name", input.name],
      ["slug", input.slug],
      ["position", input.position],
      ["status", input.status],
      ["is_home_featured", input.isHomeFeatured],
      ["image_public_id", input.imagePublicId],
      ["description", input.description],
      ["image_url", input.imageUrl],
      ["icon", input.icon],
    ],
    2,
  );
  const result = await c.query<Row>(
    `UPDATE categories SET ${set.sql} WHERE id = $1 RETURNING ${CATEGORY_COLUMNS}`,
    [input.id, ...set.params],
  );
  const after = result.rows[0];
  return { entityId: input.id, before, after, data: after };
}

export async function softDeleteCategory(c: PoolClient, input: { id: string }): Promise<MutationOutcome<{ id: string }>> {
  const before = await lockCategory(c, input.id);
  await c.query(`UPDATE categories SET deleted_at = now() WHERE id = $1`, [input.id]);
  return { entityId: input.id, before, after: { ...before, deleted: true }, data: { id: input.id } };
}

export type AdminPage<T> = { items: T[]; page: number; pageSize: number; total: number; totalPages: number };

async function pageOf<T extends Row>(
  db: Pick<Pool, "query">,
  page: number,
  countSql: string,
  rowsSql: string,
  params: unknown[] = [],
): Promise<AdminPage<T>> {
  const count = await db.query<{ total: string }>(countSql, params);
  const total = Number(count.rows[0].total);
  const totalPages = Math.max(1, Math.ceil(total / ADMIN_PAGE_SIZE));
  const clamped = Math.min(Math.max(1, page), totalPages);
  const rows = await db.query<T>(rowsSql, [...params, ADMIN_PAGE_SIZE, (clamped - 1) * ADMIN_PAGE_SIZE]);
  return { items: rows.rows, page: clamped, pageSize: ADMIN_PAGE_SIZE, total, totalPages };
}

export type CategoryOptionDTO = {
  id: string;
  name: string;
  slug: string;
  imageUrl: string | null;
  status: "active" | "hidden";
};

/** Todas las categorías no borradas (id, nombre, slug, imagen, estado) para selects/comboboxes; recorre todas las páginas. Activas primero. */
export async function listCategoryOptions(db: Pick<Pool, "query">): Promise<CategoryOptionDTO[]> {
  const options: CategoryOptionDTO[] = [];
  let page = 1;
  for (;;) {
    const result = await listCategories(db, page);
    for (const item of result.items) {
      options.push({
        id: item.id,
        name: item.name,
        slug: item.slug,
        imageUrl: item.imageUrl,
        status: item.status,
      });
    }
    if (page >= result.totalPages) break;
    page += 1;
  }
  return options.sort((a, b) => {
    if (a.status !== b.status) return a.status === "active" ? -1 : 1;
    return a.name.localeCompare(b.name, "es");
  });
}

export type CategoryOriginSource = "admin" | "provider" | "unknown";

export type CategoryRowDTO = {
  id: string;
  name: string;
  slug: string;
  imagePublicId: string | null;
  description: string | null;
  imageUrl: string | null;
  icon: string;
  position: number;
  status: "active" | "hidden";
  isHomeFeatured: boolean;
  originSource: CategoryOriginSource;
  originProvider: string | null;
  productCount: number;
  updatedAt: string;
};

/** `productCount` cuenta productos vivos: la confirmación de borrado lo usa (AC-PROD-13). */
export function listCategories(
  db: Pick<Pool, "query">,
  page: number,
): Promise<AdminPage<CategoryRowDTO>> {
  return pageOf<CategoryRowDTO>(
    db,
    page,
    `SELECT count(*)::text AS total FROM categories WHERE deleted_at IS NULL`,
    `SELECT c.id, c.name, c.slug, c.image_public_id AS "imagePublicId",
            c.description, c.image_url AS "imageUrl", c.icon, c.position, c.status,
            c.is_home_featured AS "isHomeFeatured",
            c.origin_source AS "originSource", c.origin_provider AS "originProvider",
            (SELECT count(DISTINCT p.id)::int FROM products p
              WHERE p.deleted_at IS NULL
                AND (EXISTS (SELECT 1 FROM product_categories pc
                              WHERE pc.product_id = p.id AND pc.category_id = c.id)
                     OR (NOT EXISTS (SELECT 1 FROM product_categories pc WHERE pc.product_id = p.id)
                         AND p.category_id = c.id))) AS "productCount",
            c.updated_at::text AS "updatedAt"
     FROM categories c WHERE c.deleted_at IS NULL
     ORDER BY c.position, lower(c.name), c.id LIMIT $1 OFFSET $2`,
  );
}

// ---------------------------------------------------------------------------
// A2 — productos (+ cover por public_id)
// ---------------------------------------------------------------------------

const PRODUCT_COLUMNS =
  "id, category_id, cover_category_id, input_schema, title, slug, description, description_html, requirements, requirements_html, requirements_title, instructions, instructions_html, instructions_title, is_featured, position, status, manual_fulfillment_type";

type ProductCreate = z.output<typeof productCreateSchema>;
type ProductUpdate = z.output<typeof productUpdateSchema>;

type PreparedDescription = { description: string | null; descriptionHtml: string | null };

function prepareDescription(raw: string | null | undefined): PreparedDescription {
  if (raw === undefined || raw === null) return { description: null, descriptionHtml: null };
  const result = sanitizeProductDescriptionHtml(raw);
  if (!result.ok) throw new BusinessError(CONTENT_HTML_TOO_LARGE);
  if (result.html === "") return { description: null, descriptionHtml: null };
  return { description: htmlToPlainText(result.html, 5000), descriptionHtml: result.html };
}

type PreparedContentHtml = { html: string | null; plain: string | null };

/** Requisitos/instrucciones HTML: mismo saneo y tope que la descripción; deriva texto plano. */
function prepareContentHtml(raw: string | null | undefined): PreparedContentHtml {
  if (raw === undefined || raw === null) return { html: null, plain: null };
  const result = sanitizeProductDescriptionHtml(raw);
  if (!result.ok) throw new BusinessError(CONTENT_HTML_TOO_LARGE);
  if (result.html === "") return { html: null, plain: null };
  return { html: result.html, plain: htmlToPlainText(result.html, 5000) };
}

/** Auditoría acotada de descripción: hash y bytes, nunca HTML ni texto completo. */
function descriptionAuditMeta(row: Row, html: string): Record<string, unknown> {
  return {
    slug: row.slug,
    title: row.title,
    status: row.status,
    version: null,
    publishedVersion: null,
    htmlSha256: createHash("sha256").update(html, "utf8").digest("hex"),
    htmlBytes: Buffer.byteLength(html, "utf8"),
  };
}

/** Auditoría de requisitos/instrucciones: hash y bytes por campo HTML, nunca el contenido. */
function contentAuditMeta(
  row: Row,
  fields: Array<[name: string, html: string | null]>,
): Record<string, unknown> {
  const meta: Record<string, unknown> = {
    slug: row.slug,
    title: row.title,
    status: row.status,
    requirementsTitle: typeof row.requirements_title === "string" ? row.requirements_title : null,
    instructionsTitle: typeof row.instructions_title === "string" ? row.instructions_title : null,
  };
  for (const [name, html] of fields) {
    if (html === null) {
      meta[`${name}Sha256`] = null;
      meta[`${name}Bytes`] = 0;
      continue;
    }
    meta[`${name}Sha256`] = createHash("sha256").update(html, "utf8").digest("hex");
    meta[`${name}Bytes`] = Buffer.byteLength(html, "utf8");
  }
  return meta;
}

/** Hash y bytes de un campo HTML sin exponer su contenido en `audit_log`. */
function htmlAuditFields(prefix: string, value: unknown): Record<string, unknown> {
  if (typeof value !== "string") {
    return { [`${prefix}Sha256`]: null, [`${prefix}Bytes`]: 0 };
  }
  return {
    [`${prefix}Sha256`]: createHash("sha256").update(value, "utf8").digest("hex"),
    [`${prefix}Bytes`]: Buffer.byteLength(value, "utf8"),
  };
}

/**
 * Auditoría acotada de producto para cambios que no traen HTML nuevo: metadatos
 * y hashes de los tres campos HTML, nunca filas crudas ni contenido completo.
 */
function productAuditMeta(row: Row): Record<string, unknown> {
  return {
    slug: row.slug,
    title: row.title,
    status: row.status,
    requirementsTitle: typeof row.requirements_title === "string" ? row.requirements_title : null,
    instructionsTitle: typeof row.instructions_title === "string" ? row.instructions_title : null,
    ...htmlAuditFields("descriptionHtml", row.description_html),
    ...htmlAuditFields("requirementsHtml", row.requirements_html),
    ...htmlAuditFields("instructionsHtml", row.instructions_html),
  };
}

function normalizeCategoryIds(input: {
  categoryIds?: string[];
  categoryId?: string | null;
}): string[] | null {
  if (input.categoryIds !== undefined) return [...new Set(input.categoryIds)];
  if (input.categoryId !== undefined) return input.categoryId === null ? [] : [input.categoryId];
  return null;
}

async function assertCategoriesUsable(c: PoolClient, categoryIds: string[]): Promise<void> {
  if (categoryIds.length === 0) return;
  const result = await c.query<{ id: string }>(
    `SELECT id FROM categories WHERE id = ANY($1::uuid[]) AND deleted_at IS NULL`,
    [categoryIds],
  );
  if (result.rowCount !== categoryIds.length) throw new BusinessError(CATEGORY_NOT_FOUND);
}

function coverNotAssigned(): never {
  throw new AdminValidationError({ coverCategoryId: ["not_assigned"] }, VALIDATION_FAILED);
}

/** `manual_topup` admite tipos numéricos; `account_pool`/`code_pool` exigen `[]`. */
function productInputSchemaJson(manualType: ManualFulfillmentType | null, raw: unknown): string {
  if (manualType === "account_pool" || manualType === "code_pool") {
    if (raw === undefined || (Array.isArray(raw) && raw.length === 0)) return "[]";
    throw new BusinessError(INPUT_SCHEMA_INVALID);
  }
  const parsed = parseInputSchema(raw === undefined ? [] : raw, {
    allowNumber: manualType === "manual_topup",
  });
  if (!parsed.ok) throw new BusinessError(INPUT_SCHEMA_INVALID);
  return JSON.stringify(parsed.fields);
}

async function replaceProductCategories(
  c: PoolClient,
  productId: string,
  categoryIds: string[],
): Promise<void> {
  await c.query(`DELETE FROM product_categories WHERE product_id = $1`, [productId]);
  if (categoryIds.length === 0) return;
  await c.query(
    `INSERT INTO product_categories (product_id, category_id, position)
     SELECT $1::uuid, t.category_id, (t.ord - 1)::int
       FROM unnest($2::uuid[]) WITH ORDINALITY AS t(category_id, ord)`,
    [productId, categoryIds],
  );
}

export async function createProduct(c: PoolClient, input: ProductCreate): Promise<MutationOutcome<Row> & { after: Row; initialVariantId: string | null }> {
  const categoryIds = normalizeCategoryIds(input) ?? [];
  await assertCategoriesUsable(c, categoryIds);
  const coverCategoryId =
    input.coverCategoryId === undefined
      ? (categoryIds[0] ?? null)
      : input.coverCategoryId === null
        ? null
        : categoryIds.includes(input.coverCategoryId)
          ? input.coverCategoryId
          : coverNotAssigned();
  const inputSchema = productInputSchemaJson(input.manualFulfillmentType ?? null, input.inputSchema);
  const prepared = prepareDescription(input.descriptionHtml);
  const requirementsPrepared =
    input.requirementsHtml !== undefined ? prepareContentHtml(input.requirementsHtml) : null;
  const instructionsPrepared =
    input.instructionsHtml !== undefined ? prepareContentHtml(input.instructionsHtml) : null;
  const result = await c.query<Row>(
    `INSERT INTO products
       (category_id, title, slug, description, description_html,
        requirements, requirements_html, requirements_title,
        instructions, instructions_html, instructions_title,
        is_featured, position, status, manual_fulfillment_type,
        cover_category_id, input_schema)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, COALESCE($12, false), COALESCE($13, 0), COALESCE($14, 'hidden'), $15, $16, $17::jsonb)
     RETURNING ${PRODUCT_COLUMNS}`,
    [
      categoryIds[0] ?? null,
      input.title,
      input.slug,
      prepared.description,
      prepared.descriptionHtml,
      requirementsPrepared ? requirementsPrepared.plain : (input.requirements ?? null),
      requirementsPrepared ? requirementsPrepared.html : null,
      input.requirementsTitle ?? null,
      instructionsPrepared ? instructionsPrepared.plain : (input.instructions ?? null),
      instructionsPrepared ? instructionsPrepared.html : null,
      input.instructionsTitle ?? null,
      input.isFeatured ?? null,
      input.position ?? null,
      input.status ?? null,
      input.manualFulfillmentType ?? null,
      coverCategoryId,
      inputSchema,
    ],
  );
  const after = result.rows[0];
  if (categoryIds.length > 0) {
    await replaceProductCategories(c, String(after.id), categoryIds);
  }
  let initialFulfillmentType: VariantInsert["fulfillmentType"] | null = null;
  let initialVariantId: string | null = null;
  if (hasSingleAutomaticVariant(input.manualFulfillmentType)) {
    const initialVariant = input.initialVariant;
    if (!initialVariant) throw new BusinessError(VALIDATION_FAILED);
    initialFulfillmentType = initialVariant.fulfillmentType ?? "manual_chat";
    initialVariantId = await insertVariantRow(c, {
      productId: String(after.id),
      name: "Estándar",
      fulfillmentType: initialFulfillmentType,
      isEnabled: false,
      position: 0,
      inputSchema: "[]",
      stockQuantity: null,
      pricing: initialVariant.pricing,
    });
  }
  const hasNewHtml =
    input.requirementsHtml !== undefined || input.instructionsHtml !== undefined;
  const auditAfter = hasNewHtml
    ? contentAuditMeta(after, [
        ["descriptionHtml", prepared.descriptionHtml],
        ["requirementsHtml", requirementsPrepared ? requirementsPrepared.html : null],
        ["instructionsHtml", instructionsPrepared ? instructionsPrepared.html : null],
      ])
    : input.descriptionHtml !== undefined
      ? descriptionAuditMeta(after, prepared.descriptionHtml ?? "")
      : productAuditMeta(after);
  // La elección es irreversible y no pasa por `catalog.variant.create`.
  return {
    entityId: String(after.id),
    before: null,
    after: initialFulfillmentType ? { ...auditAfter, fulfillmentType: initialFulfillmentType } : auditAfter,
    data: after,
    initialVariantId,
  };
}

async function lockProduct(c: PoolClient, id: string): Promise<Row> {
  const result = await c.query<Row>(
    `SELECT ${PRODUCT_COLUMNS} FROM products WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`,
    [id],
  );
  if (!result.rows[0]) throw new BusinessError(PRODUCT_NOT_FOUND);
  return result.rows[0];
}

export async function updateProduct(
  c: PoolClient,
  input: ProductUpdate,
  actor: AdminActor,
): Promise<MutationOutcome<Row>> {
  const before = await lockProduct(c, input.id);
  if (
    input.manualFulfillmentType !== undefined &&
    input.manualFulfillmentType !== before.manual_fulfillment_type
  ) {
    throw new BusinessError(VALIDATION_FAILED);
  }
  const requestedCategoryIds = normalizeCategoryIds(input);
  let resultingCategoryIds: string[];
  if (requestedCategoryIds !== null) {
    await assertCategoriesUsable(c, requestedCategoryIds);
    resultingCategoryIds = requestedCategoryIds;
  } else {
    const current = await c.query<{ category_id: string }>(
      `SELECT pc.category_id
         FROM product_categories pc
         JOIN categories cat ON cat.id = pc.category_id AND cat.deleted_at IS NULL
        WHERE pc.product_id = $1
        ORDER BY pc.position, pc.created_at, pc.category_id`,
      [input.id],
    );
    resultingCategoryIds = current.rows.map((row) => row.category_id);
  }
  const currentCover = typeof before.cover_category_id === "string" ? before.cover_category_id : null;
  let coverCategoryId: string | null;
  if (input.coverCategoryId !== undefined) {
    if (input.coverCategoryId === null) coverCategoryId = null;
    else if (!resultingCategoryIds.includes(input.coverCategoryId)) coverNotAssigned();
    else coverCategoryId = input.coverCategoryId;
  } else {
    coverCategoryId =
      currentCover !== null && resultingCategoryIds.includes(currentCover)
        ? currentCover
        : (resultingCategoryIds[0] ?? null);
  }
  const inputSchema =
    input.inputSchema === undefined
      ? undefined
      : productInputSchemaJson(
          before.manual_fulfillment_type as ManualFulfillmentType | null,
          input.inputSchema,
        );
  const prepared = input.descriptionHtml !== undefined ? prepareDescription(input.descriptionHtml) : null;
  const requirementsPrepared =
    input.requirementsHtml !== undefined ? prepareContentHtml(input.requirementsHtml) : null;
  const instructionsPrepared =
    input.instructionsHtml !== undefined ? prepareContentHtml(input.instructionsHtml) : null;
  const set = buildSet(
    [
      ["category_id", requestedCategoryIds !== null ? (resultingCategoryIds[0] ?? null) : undefined],
      ["cover_category_id", (input.coverCategoryId !== undefined || coverCategoryId !== currentCover) ? coverCategoryId : undefined],
      ["input_schema", inputSchema],
      ["title", input.title],
      ["slug", input.slug],
      ["description", prepared ? prepared.description : undefined],
      ["description_html", prepared ? prepared.descriptionHtml : undefined],
      ["requirements", requirementsPrepared ? requirementsPrepared.plain : input.requirements],
      ["requirements_html", requirementsPrepared ? requirementsPrepared.html : undefined],
      ["requirements_title", input.requirementsTitle],
      ["instructions", instructionsPrepared ? instructionsPrepared.plain : input.instructions],
      ["instructions_html", instructionsPrepared ? instructionsPrepared.html : undefined],
      ["instructions_title", input.instructionsTitle],
      ["is_featured", input.isFeatured],
      ["position", input.position],
      ["status", input.status],
    ],
    2,
  );
  // input_schema viaja como texto JSON: el cast va en el SET, no en el valor.
  const sql = set.sql.replace(/\binput_schema = (\$\d+)/, "input_schema = $1::jsonb");
  const result = await c.query<Row>(
    `UPDATE products SET ${sql} WHERE id = $1 RETURNING ${PRODUCT_COLUMNS}`,
    [input.id, ...set.params],
  );
  if (requestedCategoryIds !== null) {
    await replaceProductCategories(c, input.id, requestedCategoryIds);
  }
  const after = result.rows[0];
  if (after.status === "hidden") {
    await removeHomePromoProductTx(c, input.id, actor);
  }
  const hasNewHtml =
    input.requirementsHtml !== undefined || input.instructionsHtml !== undefined;
  if (hasNewHtml) {
    const beforeReq = typeof before.requirements_html === "string" ? before.requirements_html : null;
    const beforeInst = typeof before.instructions_html === "string" ? before.instructions_html : null;
    const beforeDesc = typeof before.description_html === "string" ? before.description_html : null;
    return {
      entityId: input.id,
      before: contentAuditMeta(before, [
        ["descriptionHtml", beforeDesc],
        ["requirementsHtml", beforeReq],
        ["instructionsHtml", beforeInst],
      ]),
      after: contentAuditMeta(after, [
        ["descriptionHtml", prepared ? prepared.descriptionHtml : (typeof after.description_html === "string" ? after.description_html : null)],
        ["requirementsHtml", requirementsPrepared ? requirementsPrepared.html : (typeof after.requirements_html === "string" ? after.requirements_html : null)],
        ["instructionsHtml", instructionsPrepared ? instructionsPrepared.html : (typeof after.instructions_html === "string" ? after.instructions_html : null)],
      ]),
      data: after,
    };
  }
  if (prepared) {
    const beforeHtml = typeof before.description_html === "string" ? before.description_html : "";
    return {
      entityId: input.id,
      before: descriptionAuditMeta(before, beforeHtml),
      after: descriptionAuditMeta(after, prepared.descriptionHtml ?? ""),
      data: after,
    };
  }
  return {
    entityId: input.id,
    before: productAuditMeta(before),
    after: productAuditMeta(after),
    data: after,
  };
}

type ProductCover = z.output<typeof productCoverSchema>;
type ProductProviderImagesList = z.output<typeof productProviderImagesListSchema>;
type SelectProductProviderImage = z.output<typeof selectProductProviderImageSchema>;
const IMAGE_COLUMNS = "id, product_id, public_id, version, width, height, format, is_cover, position";

/** Agrega la imagen como portada y desmarca la anterior; NUNCA borra filas de `product_images`. */
export async function setProductCover(c: PoolClient, input: ProductCover): Promise<MutationOutcome<Row>> {
  await lockProduct(c, input.productId);
  const previous = await c.query<Row>(
    `SELECT ${IMAGE_COLUMNS} FROM product_images WHERE product_id = $1 AND is_cover`,
    [input.productId],
  );
  await c.query(`UPDATE product_images SET is_cover = false WHERE product_id = $1 AND is_cover`, [input.productId]);
  const inserted = await c.query<Row>(
    `INSERT INTO product_images (product_id, public_id, version, width, height, format, is_cover, position)
     VALUES ($1, $2, $3, $4, $5, $6, true,
             (SELECT COALESCE(max(position) + 1, 0) FROM product_images WHERE product_id = $1))
     RETURNING ${IMAGE_COLUMNS}`,
    [input.productId, input.publicId, input.version ?? null, input.width ?? null, input.height ?? null, input.format ?? null],
  );
  const after = inserted.rows[0];
  return { entityId: input.productId, before: previous.rows[0] ?? null, after, data: after };
}

export type ProductProviderImageDTO = {
  id: string;
  imageKey: "square" | "rectangular" | "smallSquare";
  isCover: boolean;
  isEffectiveCover: boolean;
  src: string | null;
};

type ProductProviderImageRow = {
  id: string;
  imageKey: ProductProviderImageDTO["imageKey"];
  isCover: boolean;
  publicId: string;
  version: number | null;
};

export async function listProductProviderImages(
  db: Pick<Pool, "query">,
  input: ProductProviderImagesList,
): Promise<AdminPage<ProductProviderImageDTO>> {
  const [coverState, page] = await Promise.all([
    db.query<{ id: string; isCover: boolean; isProvider: boolean }>(
      `SELECT id, is_cover AS "isCover",
              provider_product_image_id IS NOT NULL AS "isProvider"
         FROM product_images
        WHERE product_id = $1
        ORDER BY is_cover DESC, position, created_at, id
        LIMIT 1`,
      [input.productId],
    ),
    pageOf<ProductProviderImageRow>(
      db,
      input.page,
      `SELECT count(*)::text AS total
         FROM product_images image
         JOIN provider_product_images source ON source.id = image.provider_product_image_id
        WHERE image.product_id = $1`,
      `SELECT image.id, source.image_key AS "imageKey", image.is_cover AS "isCover",
              image.public_id AS "publicId", image.version
         FROM product_images image
         JOIN provider_product_images source ON source.id = image.provider_product_image_id
        WHERE image.product_id = $1
        ORDER BY image.is_cover DESC, image.position, image.created_at, image.id
        LIMIT $2 OFFSET $3`,
      [input.productId],
    ),
  ]);
  // La tienda usa la primera imagen del producto como portada si no hay una explícita.
  // Solo marcamos la portada por defecto cuando esa primera imagen es de proveedor.
  const firstImage = coverState.rows[0];
  const effectiveCoverId =
    firstImage && !firstImage.isCover && firstImage.isProvider ? firstImage.id : null;
  return {
    ...page,
    items: page.items.map((image) => ({
      id: image.id,
      imageKey: image.imageKey,
      isCover: image.isCover,
      isEffectiveCover: image.id === effectiveCoverId,
      src: buildCoverUrl(process.env.CLOUDINARY_CLOUD_NAME, image.publicId, image.version),
    })),
  };
}

export async function selectProductProviderImage(
  c: PoolClient,
  input: SelectProductProviderImage,
): Promise<MutationOutcome<Row>> {
  await lockProduct(c, input.productId);
  const target = await c.query<Row>(
    `SELECT ${IMAGE_COLUMNS}, provider_product_image_id
       FROM product_images
      WHERE product_id = $1 AND id = $2 AND provider_product_image_id IS NOT NULL
      FOR UPDATE`,
    [input.productId, input.imageId],
  );
  if (!target.rows[0]) throw new BusinessError(PRODUCT_NOT_FOUND);

  const previous = await c.query<Row>(
    `SELECT ${IMAGE_COLUMNS} FROM product_images WHERE product_id = $1 AND is_cover FOR UPDATE`,
    [input.productId],
  );
  await c.query(`UPDATE product_images SET is_cover = false WHERE product_id = $1 AND is_cover`, [input.productId]);
  const selected = await c.query<Row>(
    `UPDATE product_images
        SET is_cover = true
      WHERE product_id = $1 AND id = $2
      RETURNING ${IMAGE_COLUMNS}, provider_product_image_id`,
    [input.productId, input.imageId],
  );
  const after = selected.rows[0];
  return { entityId: input.productId, before: previous.rows[0] ?? null, after, data: after };
}

export type ProductCategoryDTO = {
  id: string;
  name: string;
  slug: string;
  imageUrl: string | null;
};

export type BuyerFieldsMode = "manual_topup" | "provider" | "none";

export type ProductRowDTO = {
  id: string;
  title: string;
  slug: string;
  status: "active" | "hidden";
  manualFulfillmentType: ManualFulfillmentType | null;
  categoryId: string | null;
  categoryName: string | null;
  categoryIds: string[];
  categories: ProductCategoryDTO[];
  coverCategoryId: string | null;
  inputSchema: InputSchemaFieldV1[];
  provider: string | null;
  buyerFieldsMode: BuyerFieldsMode;
  isFeatured: boolean;
  position: number;
  description: string | null;
  descriptionHtml: string | null;
  requirements: string | null;
  requirementsHtml: string | null;
  requirementsTitle: string | null;
  instructions: string | null;
  instructionsHtml: string | null;
  instructionsTitle: string | null;
  variantCount: number;
  /**
   * Suma de stock disponible (códigos / espejo / stock_quantity). Null si no hay variantes o si
   * un `account_pool`/`code_pool` manual es ilimitado.
   */
  stockAvailable: number | null;
  coverSrc: string | null;
  /** Imagen propia del producto (`product_images` cover); null si no tiene o falta Cloudinary. */
  productImageSrc: string | null;
  updatedAt: string;
};

export type ProductListInput = {
  page: number;
  q?: string;
  status?: "active" | "hidden";
  category?: "all" | "none" | string;
  provider?: "all" | string;
  stock?: "all" | "in" | "out";
  variants?: "all" | "0" | "1" | "2" | "3plus";
};

/** Origen visible del producto: proveedor de la primera variante viva. */
const PRODUCT_PROVIDER_SQL = `(SELECT pv.provider
   FROM product_variants v
   JOIN provider_variants pv ON pv.id = v.provider_variant_id
  WHERE v.product_id = p.id AND v.deleted_at IS NULL
  ORDER BY v.position, v.created_at, v.id
  LIMIT 1)`;

const PRODUCT_VARIANT_COUNT_SQL = `(SELECT count(*)::int FROM product_variants v
  WHERE v.product_id = p.id AND v.deleted_at IS NULL)`;

const PRODUCT_STOCK_AVAILABLE_SQL = `(SELECT CASE
   WHEN count(*) = 0 THEN NULL
   WHEN p.manual_fulfillment_type IN ('account_pool', 'code_pool')
    AND bool_and(v.fulfillment_type = 'manual_chat' AND v.stock_quantity IS NULL) THEN NULL
   ELSE COALESCE(SUM(
     CASE v.fulfillment_type
       WHEN 'own_stock' THEN (
         SELECT count(*)::int FROM stock_units su
         WHERE su.variant_id = v.id AND su.status = 'available'
       )
       WHEN 'manual_chat' THEN COALESCE(v.stock_quantity, 0)
       WHEN 'provider_code' THEN COALESCE(pv.stock, 0)
       WHEN 'provider_topup' THEN COALESCE(pv.stock, 0)
       ELSE 0
     END
   ), 0)::int
 END
 FROM product_variants v
 LEFT JOIN provider_variants pv ON pv.id = v.provider_variant_id
 WHERE v.product_id = p.id AND v.deleted_at IS NULL)`;

const PRODUCT_HAS_VARIANTS_SQL = `EXISTS (SELECT 1 FROM product_variants v
  WHERE v.product_id = p.id AND v.deleted_at IS NULL)`;

const PRODUCT_IN_STOCK_SQL = `(COALESCE(${PRODUCT_STOCK_AVAILABLE_SQL}, 0) > 0
  OR (${PRODUCT_STOCK_AVAILABLE_SQL} IS NULL
      AND p.manual_fulfillment_type IN ('account_pool', 'code_pool')
      AND ${PRODUCT_HAS_VARIANTS_SQL}))`;

const PRODUCT_VARIANT_COUNT_CLAUSES: Record<"0" | "1" | "2" | "3plus", string> = {
  "0": `${PRODUCT_VARIANT_COUNT_SQL} = 0`,
  "1": `${PRODUCT_VARIANT_COUNT_SQL} = 1`,
  "2": `${PRODUCT_VARIANT_COUNT_SQL} = 2`,
  "3plus": `${PRODUCT_VARIANT_COUNT_SQL} >= 3`,
};

/** Filtro por vínculos vivos en `product_categories`; `none` = sin vínculos vivos. */
function productWhere(input: ProductListInput): { where: string; params: unknown[] } {
  const clauses = ["p.deleted_at IS NULL"];
  const params: unknown[] = [];
  if (input.q) {
    params.push(input.q);
    const placeholder = `$${params.length}`;
    clauses.push(`(strpos(lower(p.title), lower(${placeholder})) > 0
      OR strpos(lower(p.slug), lower(${placeholder})) > 0
      OR EXISTS (
        SELECT 1 FROM product_variants v
        WHERE v.product_id = p.id AND v.deleted_at IS NULL
          AND strpos(lower(v.name), lower(${placeholder})) > 0
      ))`);
  }
  if (input.status) {
    params.push(input.status);
    clauses.push(`p.status = $${params.length}`);
  }
  if (input.category && input.category !== "all") {
    if (input.category === "none") {
      clauses.push(`NOT EXISTS (
        SELECT 1 FROM product_categories pc
        JOIN categories cat ON cat.id = pc.category_id AND cat.deleted_at IS NULL
        WHERE pc.product_id = p.id
      ) AND NOT (
        NOT EXISTS (SELECT 1 FROM product_categories pc WHERE pc.product_id = p.id)
        AND c.id IS NOT NULL
      )`);
    } else {
      params.push(input.category);
      const placeholder = `$${params.length}`;
      clauses.push(`(
        EXISTS (
          SELECT 1 FROM product_categories pc
          JOIN categories cat ON cat.id = pc.category_id AND cat.deleted_at IS NULL
          WHERE pc.product_id = p.id AND pc.category_id = ${placeholder}
        )
        OR (
          NOT EXISTS (SELECT 1 FROM product_categories pc WHERE pc.product_id = p.id)
          AND p.category_id = ${placeholder} AND c.id IS NOT NULL
        )
      )`);
    }
  }
  if (input.provider && input.provider !== "all") {
    if (input.provider === "admin") {
      clauses.push(`${PRODUCT_PROVIDER_SQL} IS NULL`);
    } else {
      params.push(input.provider);
      clauses.push(`${PRODUCT_PROVIDER_SQL} = $${params.length}`);
    }
  }
  if (input.stock === "in") {
    clauses.push(PRODUCT_IN_STOCK_SQL);
  } else if (input.stock === "out") {
    clauses.push(`NOT ${PRODUCT_IN_STOCK_SQL}`);
  }
  if (input.variants && input.variants !== "all") {
    clauses.push(PRODUCT_VARIANT_COUNT_CLAUSES[input.variants]);
  }
  return { where: clauses.join(" AND "), params };
}

/** Proveedores distintos presentes en variantes vivas del catálogo (orden alfabético). */
export async function listProductProviders(db: Pick<Pool, "query">): Promise<string[]> {
  const result = await db.query<{ provider: string }>(
    `SELECT pv.provider
       FROM product_variants v
       JOIN provider_variants pv ON pv.id = v.provider_variant_id
       JOIN products p ON p.id = v.product_id AND p.deleted_at IS NULL
      WHERE v.deleted_at IS NULL AND btrim(pv.provider) <> ''
      GROUP BY pv.provider
      ORDER BY lower(pv.provider), pv.provider`,
  );
  return result.rows.map((row) => row.provider);
}

type ProductListRow = {
  id: string;
  title: string;
  slug: string;
  status: "active" | "hidden";
  manualFulfillmentType: ManualFulfillmentType | null;
  legacyCategoryId: string | null;
  legacyCategoryName: string | null;
  categoryLinkCount: number;
  categories: ProductCategoryDTO[] | null;
  coverCategoryId: string | null;
  coverImageUrl: string | null;
  inputSchema: unknown;
  provider: string | null;
  isFeatured: boolean;
  position: number;
  description: string | null;
  description_html: string | null;
  requirements: string | null;
  requirements_html: string | null;
  requirements_title: string | null;
  instructions: string | null;
  instructions_html: string | null;
  instructions_title: string | null;
  variantCount: number;
  stockAvailable: number | null;
  coverPublicId: string | null;
  coverVersion: number | null;
  updatedAt: string;
};

function toProductRowDTO(row: ProductListRow): ProductRowDTO {
  const categories = Array.isArray(row.categories) ? row.categories : [];
  const legacyLive = row.categoryLinkCount === 0 && row.legacyCategoryId !== null && row.legacyCategoryName !== null;
  const first = categories[0] ?? null;
  const provider = row.provider ?? null;
  const manualType = row.manualFulfillmentType;
  const parsedSchema = parseInputSchema(row.inputSchema, {
    allowNumber: manualType === "manual_topup",
  });
  const inputSchema = parsedSchema.ok ? parsedSchema.fields : [];
  const buyerFieldsMode: BuyerFieldsMode =
    manualType === "manual_topup"
      ? "manual_topup"
      : manualType === null && (provider === "centralone" || provider === "hexz")
        ? "provider"
        : "none";
  const productImageSrc = row.coverPublicId
    ? buildCoverUrl(process.env.CLOUDINARY_CLOUD_NAME, row.coverPublicId, row.coverVersion)
    : null;
  const coverSrc =
    typeof row.coverImageUrl === "string" && row.coverImageUrl.trim() !== ""
      ? row.coverImageUrl
      : productImageSrc;
  return {
    id: row.id,
    title: row.title,
    slug: row.slug,
    status: row.status,
    manualFulfillmentType: manualType,
    categoryId: first ? first.id : legacyLive ? row.legacyCategoryId : null,
    categoryName: first ? first.name : legacyLive ? row.legacyCategoryName : null,
    categoryIds: categories.map((category) => category.id),
    categories,
    coverCategoryId: row.coverCategoryId,
    inputSchema,
    provider,
    buyerFieldsMode,
    isFeatured: row.isFeatured,
    position: row.position,
    description: row.description,
    descriptionHtml: row.description_html,
    requirements: row.requirements,
    requirementsHtml: row.requirements_html,
    requirementsTitle: row.requirements_title,
    instructions: row.instructions,
    instructionsHtml: row.instructions_html,
    instructionsTitle: row.instructions_title,
    variantCount: row.variantCount,
    stockAvailable: row.stockAvailable,
    coverSrc,
    productImageSrc,
    updatedAt: row.updatedAt,
  };
}

const PRODUCT_LIST_SELECT = `SELECT p.id, p.title, p.slug, p.status,
            p.manual_fulfillment_type AS "manualFulfillmentType",
            p.category_id AS "legacyCategoryId", c.name AS "legacyCategoryName",
            (SELECT count(*)::int FROM product_categories pc WHERE pc.product_id = p.id) AS "categoryLinkCount",
            COALESCE((
              SELECT json_agg(
                json_build_object('id', cat.id, 'name', cat.name, 'slug', cat.slug, 'imageUrl', cat.image_url)
                ORDER BY pc.position, pc.created_at, cat.id
              )
              FROM product_categories pc
              JOIN categories cat ON cat.id = pc.category_id AND cat.deleted_at IS NULL
              WHERE pc.product_id = p.id
            ), '[]'::json) AS "categories",
            p.cover_category_id AS "coverCategoryId",
            cover_cat.image_url AS "coverImageUrl",
            p.input_schema AS "inputSchema",
            ${PRODUCT_PROVIDER_SQL} AS "provider",
            p.is_featured AS "isFeatured", p.position,
            p.description, p.description_html, p.requirements, p.requirements_html, p.requirements_title,
            p.instructions, p.instructions_html, p.instructions_title,
            ${PRODUCT_VARIANT_COUNT_SQL} AS "variantCount",
            ${PRODUCT_STOCK_AVAILABLE_SQL} AS "stockAvailable",
            img.public_id AS "coverPublicId", img.version AS "coverVersion",
            p.updated_at::text AS "updatedAt"
     FROM products p
     LEFT JOIN categories c ON c.id = p.category_id AND c.deleted_at IS NULL
     LEFT JOIN categories cover_cat ON cover_cat.id = p.cover_category_id AND cover_cat.deleted_at IS NULL
     LEFT JOIN LATERAL (
       SELECT public_id, version FROM product_images
       WHERE product_id = p.id AND is_cover LIMIT 1
     ) img ON true`;

/** DTO de lista: sin `list_price` ni costos (D2/D3); sí stock agregado por variante. */
export async function listProducts(
  db: Pick<Pool, "query">,
  input: ProductListInput,
): Promise<AdminPage<ProductRowDTO>> {
  const { where, params } = productWhere(input);
  const count = await db.query<{ total: string }>(
    `SELECT count(*)::text AS total FROM products p
     LEFT JOIN categories c ON c.id = p.category_id AND c.deleted_at IS NULL
     WHERE ${where}`,
    params,
  );
  const total = Number(count.rows[0].total);
  const totalPages = Math.max(1, Math.ceil(total / ADMIN_PAGE_SIZE));
  const page = Math.min(Math.max(1, input.page), totalPages);
  const rows = await db.query<ProductListRow>(
    `${PRODUCT_LIST_SELECT}
     WHERE ${where}
     ORDER BY p.position, lower(p.title), p.id
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, ADMIN_PAGE_SIZE, (page - 1) * ADMIN_PAGE_SIZE],
  );
  return {
    items: rows.rows.map(toProductRowDTO),
    page,
    pageSize: ADMIN_PAGE_SIZE,
    total,
    totalPages,
  };
}

/** Producto individual para la página dedicada `/admin/productos/[id]`; `null` si no existe o fue archivado. */
export async function getProduct(
  db: Pick<Pool, "query">,
  input: { id: string },
): Promise<ProductRowDTO | null> {
  const result = await db.query<ProductListRow>(
    `${PRODUCT_LIST_SELECT}
     WHERE p.id = $1 AND p.deleted_at IS NULL
     LIMIT 1`,
    [input.id],
  );
  return result.rows[0] ? toProductRowDTO(result.rows[0]) : null;
}

// ---------------------------------------------------------------------------
// A3 — variantes (costo base USD + 4 recargos, sin proveedor/comisión)
// ---------------------------------------------------------------------------

const MARKUP_COLUMNS: Record<MarkupKey, string> = {
  boliviaClient: "markup_bolivia_client_pct",
  boliviaReseller: "markup_bolivia_reseller_pct",
  foreignClient: "markup_foreign_client_pct",
  foreignReseller: "markup_foreign_reseller_pct",
};

const VARIANT_COLUMNS = [
  "id", "product_id", "name", "fulfillment_type", "price_mode", "is_enabled", "position", "input_schema",
  "provider_variant_id",
  "cost_amount::text AS cost_amount", "cost_currency",
  "stock_quantity",
  "price_base_mode", "price_base_usd::text AS price_base_usd",
  ...MARKUP_KEYS.map((key) => `${MARKUP_COLUMNS[key]}::text AS ${MARKUP_COLUMNS[key]}`),
].join(", ");

function pricingEntries(pricing: PricingInput | undefined): Array<[string, unknown]> {
  if (!pricing) return [];
  const markups = normalizedMarkups(pricing.markups);
  // The admin's cost base is the cost itself, so every sale price derives from a single number.
  const costBase: Array<[string, unknown]> =
    "baseUsd" in pricing
      ? [
          ["cost_amount", pricing.baseUsd],
          ["cost_currency", "USD"],
          // `list_price` is legacy NOT NULL; the resolver never reads it.
          ["list_price", pricing.baseUsd],
        ]
      : [];
  return [
    ["price_base_mode", "derived"],
    ["price_base_usd", null],
    ...costBase,
    ...MARKUP_KEYS.map((key): [string, unknown] => [MARKUP_COLUMNS[key], markups[key]]),
  ];
}

function validatedInputSchema(raw: unknown, allowNumber = false): string {
  const parsed = parseInputSchema(raw, { allowNumber });
  if (!parsed.ok) throw new BusinessError(INPUT_SCHEMA_INVALID);
  return JSON.stringify(parsed.fields);
}

type VariantCreate = z.output<typeof variantCreateSchema>;
type VariantUpdate = z.output<typeof variantUpdateSchema>;

type VariantInsert = {
  productId: string;
  name: string;
  fulfillmentType: "own_stock" | "manual_chat";
  isEnabled: boolean;
  position: number | null;
  inputSchema: string;
  stockQuantity: number | null;
  pricing: CostBasePricingInput;
};

async function insertVariantRow(c: PoolClient, input: VariantInsert): Promise<string> {
  const entries: Array<[string, unknown]> = [
    ["product_id", input.productId],
    ["name", input.name],
    ["fulfillment_type", input.fulfillmentType],
    ["price_mode", "fixed"],
    ["is_enabled", input.isEnabled],
    ["position", input.position],
    ["input_schema", input.inputSchema],
    ["stock_quantity", input.stockQuantity],
    ...pricingEntries(input.pricing),
  ];
  const inserted = await c.query<Row>(
    `INSERT INTO product_variants (${entries.map(([column]) => column).join(", ")})
     VALUES (${entries
       .map(([column], i) => {
         if (column === "input_schema") return `$${i + 1}::jsonb`;
         if (column === "position") {
           return `COALESCE($${i + 1}::int, (SELECT COALESCE(MAX(position) + 1, 0) FROM product_variants WHERE product_id = $1 AND deleted_at IS NULL))`;
         }
         return `$${i + 1}`;
       })
       .join(", ")})
     RETURNING id`,
    entries.map(([, value]) => value),
  );
  return String(inserted.rows[0].id);
}

function derivedFulfillmentType(
  manualType: string | null,
  requested: "own_stock" | "manual_chat" | undefined,
): "own_stock" | "manual_chat" {
  if (manualType === "manual_topup" || hasSingleAutomaticVariant(manualType)) return "manual_chat";
  return requested ?? "own_stock";
}

export async function createVariant(c: PoolClient, input: VariantCreate): Promise<MutationOutcome<Row>> {
  const product = await c.query<{ manual_fulfillment_type: string | null }>(
    `SELECT manual_fulfillment_type
       FROM products
      WHERE id = $1 AND deleted_at IS NULL
      FOR UPDATE`,
    [input.productId],
  );
  if (product.rowCount === 0) throw new BusinessError(PRODUCT_NOT_FOUND);
  const manualType = product.rows[0].manual_fulfillment_type;
  let fulfillmentType: "own_stock" | "manual_chat";
  if (isInternalPoolProductType(manualType)) {
    const active = await c.query<{ fulfillment_type: string }>(
      `SELECT fulfillment_type FROM product_variants
        WHERE product_id = $1 AND deleted_at IS NULL`,
      [input.productId],
    );
    // Manual Accounts/Codes keep their single «Estándar» variant; immediate Accounts/Codes add unit variants.
    if (active.rows.some((row) => row.fulfillment_type === "manual_chat")) {
      throw new BusinessError(VARIANT_POLICY_VIOLATION);
    }
    if (input.fulfillmentType !== undefined && input.fulfillmentType !== "own_stock") {
      throw new BusinessError(VARIANT_POLICY_VIOLATION);
    }
    fulfillmentType = "own_stock";
  } else {
    fulfillmentType = derivedFulfillmentType(manualType, input.fulfillmentType);
  }

  if (
    fulfillmentType !== "manual_chat" &&
    input.stockQuantity !== undefined &&
    input.stockQuantity !== null
  ) {
    throw new BusinessError(VALIDATION_FAILED);
  }
  const stockQuantity = fulfillmentType === "manual_chat" ? (input.stockQuantity ?? null) : null;
  const id = await insertVariantRow(c, {
    productId: input.productId,
    name: input.name,
    fulfillmentType,
    isEnabled: input.isEnabled ?? false,
    position: input.position ?? null,
    inputSchema: validatedInputSchema(input.inputSchema ?? []),
    stockQuantity,
    pricing: input.pricing,
  });
  const after = await readVariant(c, id);
  return { entityId: id, before: null, after, data: after };
}

async function readVariant(db: Pick<Pool, "query">, id: string): Promise<Row> {
  const result = await db.query<Row>(`SELECT ${VARIANT_COLUMNS} FROM product_variants WHERE id = $1`, [id]);
  return result.rows[0];
}

export async function updateVariant(c: PoolClient, input: VariantUpdate): Promise<MutationOutcome<Row>> {
  const locked = await c.query<{
    fulfillment_type: string;
    stock_quantity: number | null;
    provider_variant_id: string | null;
    provider: string | null;
    manual_fulfillment_type: string | null;
  }>(
    `SELECT v.fulfillment_type, v.stock_quantity, v.provider_variant_id, pv.provider, p.manual_fulfillment_type
       FROM product_variants v
       JOIN products p ON p.id = v.product_id
       LEFT JOIN provider_variants pv ON pv.id = v.provider_variant_id
      WHERE v.id = $1 AND v.deleted_at IS NULL
      FOR UPDATE OF v`,
    [input.id],
  );
  const current = locked.rows[0];
  if (!current) throw new BusinessError(VARIANT_NOT_FOUND);
  const isProvider = current.provider_variant_id !== null || current.fulfillment_type.startsWith("provider_");
  const isSingleVariantProduct = hasSingleAutomaticVariant(current.manual_fulfillment_type);
  const inputSchema =
    input.inputSchema === undefined
      ? undefined
      : validatedInputSchema(
          input.inputSchema,
          current.manual_fulfillment_type === "manual_topup",
        );
  // El proveedor sigue siendo dueño del costo, moneda y stock; el catálogo administra lo visible.
  if (isProvider) {
    if (input.stockQuantity !== undefined) throw new BusinessError(VARIANT_POLICY_VIOLATION);
    if (
      current.provider !== "centralone" &&
      current.provider !== "hexz" &&
      inputSchema?.length
    ) {
      throw new BusinessError(VARIANT_POLICY_VIOLATION);
    }
  }
  if (isSingleVariantProduct && current.fulfillment_type === "manual_chat") {
    // Solo los productos creados antes de la elección de entrega tienen tope: se conserva o se quita, nunca se estrena.
    if (typeof input.stockQuantity === "number" && current.stock_quantity === null) {
      throw new BusinessError(VARIANT_POLICY_VIOLATION);
    }
  } else if (
    input.stockQuantity !== undefined &&
    current.fulfillment_type !== "manual_chat"
  ) {
    throw new BusinessError(VARIANT_POLICY_VIOLATION);
  }

  // The admin owns the cost base of its variants; the provider sync owns the other one.
  if (input.pricing && "baseUsd" in input.pricing === isProvider) {
    throw new BusinessError(VARIANT_POLICY_VIOLATION);
  }

  const before = await readVariant(c, input.id);
  const set = buildSet(
    [
      ["name", input.name],
      ["is_enabled", input.isEnabled],
      ["position", input.position],
      ["input_schema", inputSchema],
      ["stock_quantity", input.stockQuantity],
      ...pricingEntries(input.pricing),
    ],
    2,
  );
  // input_schema viaja como texto JSON: el cast va en el SET, no en el valor.
  const sql = set.sql.replace(/\binput_schema = (\$\d+)/, "input_schema = $1::jsonb");
  await c.query(`UPDATE product_variants SET ${sql} WHERE id = $1`, [input.id, ...set.params]);
  const after = await readVariant(c, input.id);
  return { entityId: input.id, before, after, data: after };
}

export async function deleteVariant(
  c: PoolClient,
  input: { id: string },
): Promise<MutationOutcome<{ id: string }>> {
  const locked = await c.query<{
    id: string;
    fulfillment_type: string;
    manual_fulfillment_type: string | null;
  }>(
    `SELECT v.id, v.fulfillment_type, p.manual_fulfillment_type
       FROM product_variants v
       JOIN products p ON p.id = v.product_id
      WHERE v.id = $1 AND v.deleted_at IS NULL
      FOR UPDATE OF v`,
    [input.id],
  );
  if (!locked.rows[0]) throw new BusinessError(VARIANT_NOT_FOUND);
  if (
    isInternalPoolProductType(locked.rows[0].manual_fulfillment_type) &&
    locked.rows[0].fulfillment_type === "manual_chat"
  ) {
    throw new BusinessError(VARIANT_POLICY_VIOLATION);
  }
  const before = await readVariant(c, input.id);
  await c.query(`UPDATE product_variants SET deleted_at = now() WHERE id = $1`, [input.id]);
  return { entityId: input.id, before, after: { ...before, deleted: true }, data: { id: input.id } };
}

export async function reorderVariants(
  c: PoolClient,
  input: { productId: string; variantIds: string[] },
): Promise<MutationOutcome<{ productId: string; variantIds: string[] }>> {
  const product = await c.query<{ id: string; manual_fulfillment_type: string | null }>(
    `SELECT id, manual_fulfillment_type FROM products WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`,
    [input.productId],
  );
  if (product.rowCount === 0) throw new BusinessError(PRODUCT_NOT_FOUND);
  const current = await c.query<{ id: string; fulfillment_type: string }>(
    `SELECT id, fulfillment_type FROM product_variants
      WHERE product_id = $1 AND deleted_at IS NULL
      ORDER BY position, created_at, id
      FOR UPDATE`,
    [input.productId],
  );
  if (
    isInternalPoolProductType(product.rows[0].manual_fulfillment_type) &&
    current.rows.some((row) => row.fulfillment_type === "manual_chat")
  ) {
    throw new BusinessError(VARIANT_POLICY_VIOLATION);
  }
  const currentIds = current.rows.map((row) => row.id);
  const requested = input.variantIds;
  const requestedSet = new Set(requested);
  if (
    requestedSet.size !== requested.length ||
    requested.length !== currentIds.length ||
    currentIds.some((id) => !requestedSet.has(id))
  ) {
    throw new BusinessError(VALIDATION_FAILED);
  }
  await c.query(
    `UPDATE product_variants v
        SET position = (t.ord - 1)::int
       FROM unnest($2::uuid[]) WITH ORDINALITY AS t(id, ord)
      WHERE v.id = t.id AND v.product_id = $1 AND v.deleted_at IS NULL`,
    [input.productId, requested],
  );
  return {
    entityId: input.productId,
    before: { productId: input.productId, variantIds: currentIds },
    after: { productId: input.productId, variantIds: requested },
    data: { productId: input.productId, variantIds: requested },
  };
}

export type VariantPricingDTO = {
  baseMode: "manual" | "derived";
  /** With `derived` this is the current cost in USD (null if a BOB cost has no rate). */
  baseUsd: string | null;
  markups: PriceMarkups;
};

export type VariantRowDTO = {
  id: string;
  productId: string;
  name: string;
  fulfillmentType: "own_stock" | "manual_chat" | "provider_code" | "provider_topup";
  isEnabled: boolean;
  position: number;
  isProvider: boolean;
  provider: string | null;
  costAmount: string | null;
  costCurrency: "BOB" | "USD" | null;
  /** `manual_chat`; NULL = sin tope. */
  stockQuantity: number | null;
  /** Códigos `available` para `own_stock`; null en otros tipos. */
  availableUnits: number | null;
  /** Unidades reservadas y entregadas; solo en la variante inmediata de `account_pool`/`code_pool`. */
  reservedUnits?: number;
  deliveredUnits?: number;
  /** Stock espejado del proveedor; null si no aplica. */
  providerStock: number | null;
  /** null when the variant has no price yet. */
  pricing: VariantPricingDTO | null;
  inputSchema: InputSchemaFieldV1[];
  updatedAt: string;
};

type VariantListRow = {
  id: string;
  productId: string;
  name: string;
  fulfillmentType: VariantRowDTO["fulfillmentType"];
  isEnabled: boolean;
  position: number;
  providerVariantId: string | null;
  provider: string | null;
  costAmount: string | null;
  costCurrency: "BOB" | "USD" | null;
  stockQuantity: number | null;
  availableUnits: number | null;
  reservedUnits: number;
  deliveredUnits: number;
  providerStock: number | null;
  inputSchema: unknown;
  manualFulfillmentType: string | null;
  updatedAt: string;
  baseMode: VariantPricingDTO["baseMode"];
  baseUsd: string | null;
} & PriceMarkups;

/** Lectura tolerante del jsonb: un input_schema inválido se muestra vacío y se reescribe al guardar. */
function listInputSchema(raw: unknown, allowNumber: boolean): InputSchemaFieldV1[] {
  const parsed = parseInputSchema(raw, { allowNumber });
  return parsed.ok ? parsed.fields : [];
}

/** Costs come with 4+ decimals; the form accepts 2, so padding zeros are dropped and real digits kept. */
function trimToCents(amount: string): string {
  return amount.replace(/(\.\d{2}\d*?)0+$/, "$1");
}

function pricingDTO(row: VariantListRow, rate: string | null): VariantPricingDTO | null {
  let baseUsd = row.baseUsd;
  if (row.baseMode === "derived") {
    if (row.costAmount === null || row.costCurrency === null) return null;
    baseUsd =
      row.costCurrency !== "USD" && rate === null
        ? null
        : convertCostToCurrency(row.costAmount, row.costCurrency, "USD", rate);
  } else if (baseUsd === null) {
    return null;
  }
  const markups = normalizedMarkups(undefined);
  for (const key of MARKUP_KEYS) markups[key] = row[key];
  return { baseMode: row.baseMode, baseUsd: baseUsd === null ? null : trimToCents(baseUsd), markups };
}

/** Variantes de un producto para el drawer: precios camelCase y `isProvider` sin exponer el vínculo crudo. */
export async function listVariants(
  db: Pick<Pool, "query">,
  input: { productId: string },
): Promise<VariantRowDTO[]> {
  const columns = [
    `v.id`,
    `v.product_id AS "productId"`,
    `v.name`,
    `v.fulfillment_type AS "fulfillmentType"`,
    `v.is_enabled AS "isEnabled"`,
    `v.position`,
    `v.provider_variant_id AS "providerVariantId"`,
    `pv.provider AS "provider"`,
    `v.cost_amount::text AS "costAmount"`,
    `v.cost_currency AS "costCurrency"`,
    `v.stock_quantity AS "stockQuantity"`,
    `(SELECT count(*)::int FROM stock_units su
        WHERE su.variant_id = v.id AND su.status = 'available') AS "availableUnits"`,
    `(SELECT count(*)::int FROM stock_units su
        WHERE su.variant_id = v.id AND su.status = 'reserved') AS "reservedUnits"`,
    `(SELECT count(*)::int FROM stock_units su
        WHERE su.variant_id = v.id AND su.status = 'delivered') AS "deliveredUnits"`,
    `pv.stock AS "providerStock"`,
    `v.input_schema AS "inputSchema"`,
    `p.manual_fulfillment_type AS "manualFulfillmentType"`,
    `v.price_base_mode AS "baseMode"`,
    `v.price_base_usd::text AS "baseUsd"`,
    ...MARKUP_KEYS.map((key) => `v.${MARKUP_COLUMNS[key]}::text AS "${key}"`),
    `v.updated_at::text AS "updatedAt"`,
  ].join(", ");
  const result = await db.query<VariantListRow>(
    `SELECT ${columns}
     FROM product_variants v
     JOIN products p ON p.id = v.product_id
     LEFT JOIN provider_variants pv ON pv.id = v.provider_variant_id
     WHERE v.product_id = $1 AND v.deleted_at IS NULL
     ORDER BY v.position, v.created_at, v.id`,
    [input.productId],
  );
  const needsRate = result.rows.some((row) => row.baseMode === "derived" && row.costCurrency === "BOB");
  const rate = needsRate ? await loadLatestUsdToBobRate(db) : null;
  return result.rows.map((row) => {
    const isProvider = row.providerVariantId !== null || row.fulfillmentType.startsWith("provider_");
    const isSingleVariantProduct = hasSingleAutomaticVariant(row.manualFulfillmentType);
    return {
      id: row.id,
      productId: row.productId,
      name: row.name,
      fulfillmentType: row.fulfillmentType,
      isEnabled: row.isEnabled,
      position: row.position,
      isProvider,
      provider: row.provider,
      costAmount: row.costAmount,
      costCurrency: row.costCurrency,
      stockQuantity: row.fulfillmentType === "manual_chat" ? row.stockQuantity : null,
      availableUnits: row.fulfillmentType === "own_stock" ? row.availableUnits : null,
      ...(row.fulfillmentType === "own_stock" && isSingleVariantProduct
        ? { reservedUnits: row.reservedUnits, deliveredUnits: row.deliveredUnits }
        : {}),
      providerStock: isProvider ? row.providerStock : null,
      pricing: pricingDTO(row, rate),
      inputSchema: listInputSchema(
        row.inputSchema,
        row.manualFulfillmentType === "manual_topup",
      ),
      updatedAt: row.updatedAt,
    };
  });
}

/** Product delivery family; null when the product does not exist or was archived. */
export async function productManualFulfillmentType(
  c: PoolClient,
  productId: string,
): Promise<string | null> {
  const result = await c.query<{ manual_fulfillment_type: string | null }>(
    `SELECT manual_fulfillment_type FROM products WHERE id = $1 AND deleted_at IS NULL`,
    [productId],
  );
  if (result.rowCount === 0) throw new BusinessError(PRODUCT_NOT_FOUND);
  return result.rows[0].manual_fulfillment_type;
}

// ---------------------------------------------------------------------------
// A4 — store_settings: precio, margen y reserva (AC-PRECIOS-2/3/4/5)
// ---------------------------------------------------------------------------

type SettingsUpdate = z.output<typeof settingsUpdateSchema>;

export type SettingsView = {
  priceRoundingStep: string;
  minMarginPct: string;
  defaultCommissionPct: string;
  reservationTtlMinutes: number;
};

const SETTINGS_READ_COLUMNS = `price_rounding_step::text AS step,
       min_margin_pct::text AS margin,
       default_commission_pct::text AS commission,
       reservation_ttl_minutes`;

function settingsView(row: {
  step: string;
  margin: string;
  commission: string;
  reservation_ttl_minutes: number;
}): SettingsView {
  return {
    priceRoundingStep: row.step,
    minMarginPct: row.margin,
    defaultCommissionPct: row.commission,
    reservationTtlMinutes: row.reservation_ttl_minutes,
  };
}

/** Campos ausentes no se tocan (allowlist); `strictObject` rechaza cualquier otro. */
export async function updateSettings(
  c: PoolClient,
  input: SettingsUpdate,
  actor: AdminActor,
): Promise<MutationOutcome<SettingsView>> {
  const current = await c.query<{
    step: string;
    margin: string;
    commission: string;
    reservation_ttl_minutes: number;
  }>(`SELECT ${SETTINGS_READ_COLUMNS} FROM store_settings WHERE id = true FOR UPDATE`);
  const before = settingsView(current.rows[0]);

  const columns: Array<[string, unknown]> = [];
  if (input.priceRoundingStep !== undefined) columns.push(["price_rounding_step", input.priceRoundingStep]);
  if (input.minMarginPct !== undefined) columns.push(["min_margin_pct", input.minMarginPct]);
  if (input.defaultCommissionPct !== undefined) {
    columns.push(["default_commission_pct", input.defaultCommissionPct]);
  }
  if (input.reservationTtlMinutes !== undefined) {
    columns.push(["reservation_ttl_minutes", input.reservationTtlMinutes]);
  }

  const assignments = columns.map(([column], i) => `${column} = $${i + 1}`).join(", ");
  const updated = await c.query<{
    step: string;
    margin: string;
    commission: string;
    reservation_ttl_minutes: number;
  }>(
    `UPDATE store_settings SET ${assignments}, updated_by = $${columns.length + 1}
     WHERE id = true
     RETURNING ${SETTINGS_READ_COLUMNS}`,
    [...columns.map(([, value]) => value), actor.userId],
  );
  const after = settingsView(updated.rows[0]);
  return { entityId: null, before, after, data: after };
}

export async function readSettings(db: Pick<Pool, "query">): Promise<SettingsView> {
  const result = await db.query<{
    step: string;
    margin: string;
    commission: string;
    reservation_ttl_minutes: number;
  }>(`SELECT ${SETTINGS_READ_COLUMNS} FROM store_settings`);
  const row = result.rows[0];
  if (!row) throw new BusinessError(CONFIG_MISSING);
  return settingsView(row);
}

// ---------------------------------------------------------------------------
// A-FX — tipo de cambio USD→BOB (solo INSERT)
// ---------------------------------------------------------------------------

type FxPublish = z.output<typeof fxPublishSchema>;
export type FxRateRow = { id: string; rate: string; note: string | null; created_at: string };

export async function publishFxRate(
  c: PoolClient,
  input: FxPublish,
  actor: AdminActor,
): Promise<MutationOutcome<FxRateRow>> {
  const previous = await c.query<{ rate: string }>(
    `SELECT rate::text AS rate FROM exchange_rates
     WHERE base_currency = 'USD' AND quote_currency = 'BOB'
     ORDER BY created_at DESC, id DESC LIMIT 1`,
  );
  const inserted = await c.query<FxRateRow>(
    `INSERT INTO exchange_rates (base_currency, quote_currency, rate, note, created_by)
     VALUES ('USD', 'BOB', $1, $2, $3)
     RETURNING id, rate::text AS rate, note, created_at::text AS created_at`,
    [input.rate, input.note ?? null, actor.userId],
  );
  const after = inserted.rows[0];
  return {
    entityId: after.id,
    before: previous.rows[0] ? { rate: previous.rows[0].rate } : null,
    after: { rate: after.rate },
    data: after,
  };
}

export async function listFxRates(db: Pick<Pool, "query">): Promise<FxRateRow[]> {
  const result = await db.query<FxRateRow>(
    `SELECT id, rate::text AS rate, note, created_at::text AS created_at FROM exchange_rates
     WHERE base_currency = 'USD' AND quote_currency = 'BOB'
     ORDER BY created_at DESC, id DESC LIMIT $1`,
    [FX_HISTORY_LIMIT],
  );
  return result.rows;
}
