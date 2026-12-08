import type { Pool, PoolClient } from "pg";
import type { z } from "zod";
import {
  CATEGORY_NOT_FOUND,
  INPUT_SCHEMA_INVALID,
  PRODUCT_NOT_FOUND,
  VARIANT_NOT_FOUND,
  VARIANT_POLICY_VIOLATION,
} from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import { parseInputSchema } from "../../product-detail/lib/input-schema";
import { AdminValidationError, type AdminActor, type MutationOutcome } from "./admin-mutation";
import type {
  categoryCreateSchema,
  categoryUpdateSchema,
  fxPublishSchema,
  productCoverSchema,
  productCreateSchema,
  productUpdateSchema,
  settingsUpdateSchema,
  SlotInput,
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

const CATEGORY_COLUMNS = "id, name, slug, image_public_id, position, status";

type CategoryCreate = z.output<typeof categoryCreateSchema>;
type CategoryUpdate = z.output<typeof categoryUpdateSchema>;

export async function createCategory(c: PoolClient, input: CategoryCreate): Promise<MutationOutcome<Row>> {
  const result = await c.query<Row>(
    `INSERT INTO categories (name, slug, position, status, image_public_id)
     VALUES ($1, $2, COALESCE($3, 0), COALESCE($4, 'active'), $5)
     RETURNING ${CATEGORY_COLUMNS}`,
    [input.name, input.slug, input.position ?? null, input.status ?? null, input.imagePublicId ?? null],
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
      ["image_public_id", input.imagePublicId],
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

export function listCategories(db: Pick<Pool, "query">, page: number): Promise<AdminPage<Row>> {
  return pageOf(
    db,
    page,
    `SELECT count(*)::text AS total FROM categories WHERE deleted_at IS NULL`,
    `SELECT ${CATEGORY_COLUMNS} FROM categories WHERE deleted_at IS NULL
     ORDER BY position, lower(name), id LIMIT $1 OFFSET $2`,
  );
}

// ---------------------------------------------------------------------------
// A2 — productos (+ cover por public_id)
// ---------------------------------------------------------------------------

const PRODUCT_COLUMNS =
  "id, category_id, title, slug, description, requirements, instructions, is_featured, position, status";

type ProductCreate = z.output<typeof productCreateSchema>;
type ProductUpdate = z.output<typeof productUpdateSchema>;

async function assertCategoryUsable(c: PoolClient, categoryId: string | null | undefined): Promise<void> {
  if (categoryId == null) return;
  const result = await c.query(`SELECT 1 FROM categories WHERE id = $1 AND deleted_at IS NULL`, [categoryId]);
  if (result.rowCount === 0) throw new BusinessError(CATEGORY_NOT_FOUND);
}

export async function createProduct(c: PoolClient, input: ProductCreate): Promise<MutationOutcome<Row>> {
  await assertCategoryUsable(c, input.categoryId);
  const result = await c.query<Row>(
    `INSERT INTO products (category_id, title, slug, description, requirements, instructions, is_featured, position, status)
     VALUES ($1, $2, $3, $4, $5, $6, COALESCE($7, false), COALESCE($8, 0), COALESCE($9, 'hidden'))
     RETURNING ${PRODUCT_COLUMNS}`,
    [
      input.categoryId ?? null,
      input.title,
      input.slug,
      input.description ?? null,
      input.requirements ?? null,
      input.instructions ?? null,
      input.isFeatured ?? null,
      input.position ?? null,
      input.status ?? null,
    ],
  );
  const after = result.rows[0];
  return { entityId: String(after.id), before: null, after, data: after };
}

async function lockProduct(c: PoolClient, id: string): Promise<Row> {
  const result = await c.query<Row>(
    `SELECT ${PRODUCT_COLUMNS} FROM products WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`,
    [id],
  );
  if (!result.rows[0]) throw new BusinessError(PRODUCT_NOT_FOUND);
  return result.rows[0];
}

export async function updateProduct(c: PoolClient, input: ProductUpdate): Promise<MutationOutcome<Row>> {
  const before = await lockProduct(c, input.id);
  await assertCategoryUsable(c, input.categoryId);
  const set = buildSet(
    [
      ["category_id", input.categoryId],
      ["title", input.title],
      ["slug", input.slug],
      ["description", input.description],
      ["requirements", input.requirements],
      ["instructions", input.instructions],
      ["is_featured", input.isFeatured],
      ["position", input.position],
      ["status", input.status],
    ],
    2,
  );
  const result = await c.query<Row>(
    `UPDATE products SET ${set.sql} WHERE id = $1 RETURNING ${PRODUCT_COLUMNS}`,
    [input.id, ...set.params],
  );
  const after = result.rows[0];
  return { entityId: input.id, before, after, data: after };
}

export async function softDeleteProduct(c: PoolClient, input: { id: string }): Promise<MutationOutcome<{ id: string }>> {
  const before = await lockProduct(c, input.id);
  await c.query(`UPDATE products SET deleted_at = now() WHERE id = $1`, [input.id]);
  return { entityId: input.id, before, after: { ...before, deleted: true }, data: { id: input.id } };
}

type ProductCover = z.output<typeof productCoverSchema>;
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

export function listProducts(db: Pick<Pool, "query">, page: number): Promise<AdminPage<Row>> {
  return pageOf(
    db,
    page,
    `SELECT count(*)::text AS total FROM products WHERE deleted_at IS NULL`,
    `SELECT ${PRODUCT_COLUMNS} FROM products WHERE deleted_at IS NULL
     ORDER BY position, lower(title), id LIMIT $1 OFFSET $2`,
  );
}

// ---------------------------------------------------------------------------
// A3 — variantes (4 slots, sin proveedor/comisión)
// ---------------------------------------------------------------------------

type SlotKey = "clientBob" | "clientUsd" | "resellerBob" | "resellerUsd";
const SLOT_COLUMN_PREFIX: Record<SlotKey, string> = {
  clientBob: "price_client_bob",
  clientUsd: "price_client_usd",
  resellerBob: "price_reseller_bob",
  resellerUsd: "price_reseller_usd",
};

const VARIANT_COLUMNS = [
  "id", "product_id", "name", "fulfillment_type", "price_mode", "is_enabled", "position", "input_schema",
  "cost_amount::text AS cost_amount", "cost_currency",
  ...Object.values(SLOT_COLUMN_PREFIX).flatMap((prefix) => [
    `${prefix}_mode`,
    `${prefix}_amount::text AS ${prefix}_amount`,
    `${prefix}_margin_pct::text AS ${prefix}_margin_pct`,
  ]),
].join(", ");

/** manual → monto (margen NULL); derivado → margen (monto NULL: el calculado nunca se persiste). */
function slotEntries(slots: Partial<Record<SlotKey, SlotInput>> | undefined): Array<[string, unknown]> {
  const entries: Array<[string, unknown]> = [];
  for (const key of Object.keys(SLOT_COLUMN_PREFIX) as SlotKey[]) {
    const slot = slots?.[key];
    if (!slot) continue;
    const prefix = SLOT_COLUMN_PREFIX[key];
    entries.push([`${prefix}_mode`, slot.mode]);
    entries.push([`${prefix}_amount`, slot.mode === "manual" ? slot.amount : null]);
    entries.push([`${prefix}_margin_pct`, slot.mode === "derived" ? slot.marginPct : null]);
  }
  return entries;
}

function validatedInputSchema(raw: unknown): string {
  const parsed = parseInputSchema(raw);
  if (!parsed.ok) throw new BusinessError(INPUT_SCHEMA_INVALID);
  return JSON.stringify(parsed.fields);
}

/** `list_price` (legado NOT NULL) acompaña al slot cliente-BOB manual; sin él queda en 0 y el resolver no lo lee. */
function legacyListPrice(slots: Partial<Record<SlotKey, SlotInput>> | undefined): string | undefined {
  const slot = slots?.clientBob;
  return slot?.mode === "manual" ? slot.amount : undefined;
}

type VariantCreate = z.output<typeof variantCreateSchema>;
type VariantUpdate = z.output<typeof variantUpdateSchema>;

export async function createVariant(c: PoolClient, input: VariantCreate): Promise<MutationOutcome<Row>> {
  const product = await c.query(`SELECT 1 FROM products WHERE id = $1 AND deleted_at IS NULL`, [input.productId]);
  if (product.rowCount === 0) throw new BusinessError(PRODUCT_NOT_FOUND);

  const entries: Array<[string, unknown]> = [
    ["product_id", input.productId],
    ["name", input.name],
    ["fulfillment_type", input.fulfillmentType],
    ["price_mode", "fixed"],
    ["list_price", legacyListPrice(input.slots) ?? "0"],
    ["is_enabled", input.isEnabled ?? false],
    ["position", input.position ?? 0],
    ["input_schema", validatedInputSchema(input.inputSchema ?? [])],
    ["cost_amount", input.costAmount ?? null],
    ["cost_currency", input.costCurrency ?? null],
    ...slotEntries(input.slots),
  ];
  const inserted = await c.query<Row>(
    `INSERT INTO product_variants (${entries.map(([column]) => column).join(", ")})
     VALUES (${entries.map(([column], i) => (column === "input_schema" ? `$${i + 1}::jsonb` : `$${i + 1}`)).join(", ")})
     RETURNING id`,
    entries.map(([, value]) => value),
  );
  const id = String(inserted.rows[0].id);
  const after = await readVariant(c, id);
  return { entityId: id, before: null, after, data: after };
}

async function readVariant(db: Pick<Pool, "query">, id: string): Promise<Row> {
  const result = await db.query<Row>(`SELECT ${VARIANT_COLUMNS} FROM product_variants WHERE id = $1`, [id]);
  return result.rows[0];
}

export async function updateVariant(c: PoolClient, input: VariantUpdate): Promise<MutationOutcome<Row>> {
  const locked = await c.query<{ fulfillment_type: string; provider_variant_id: string | null }>(
    `SELECT fulfillment_type, provider_variant_id FROM product_variants
     WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`,
    [input.id],
  );
  const current = locked.rows[0];
  if (!current) throw new BusinessError(VARIANT_NOT_FOUND);
  // Variantes de proveedor (y sus slots derivados) son de la superficie Vemper, no de A3.
  if (current.provider_variant_id !== null || current.fulfillment_type.startsWith("provider_")) {
    throw new BusinessError(VARIANT_POLICY_VIOLATION);
  }

  const before = await readVariant(c, input.id);
  const listPrice = legacyListPrice(input.slots);
  const set = buildSet(
    [
      ["name", input.name],
      ["is_enabled", input.isEnabled],
      ["position", input.position],
      ["input_schema", input.inputSchema === undefined ? undefined : validatedInputSchema(input.inputSchema)],
      ["cost_amount", input.costAmount],
      ["cost_currency", input.costCurrency],
      ["list_price", listPrice],
      ...slotEntries(input.slots),
    ],
    2,
  );
  // input_schema viaja como texto JSON: el cast va en el SET, no en el valor.
  const sql = set.sql.replace(/\binput_schema = (\$\d+)/, "input_schema = $1::jsonb");
  await c.query(`UPDATE product_variants SET ${sql} WHERE id = $1`, [input.id, ...set.params]);
  const after = await readVariant(c, input.id);
  return { entityId: input.id, before, after, data: after };
}

export async function listVariants(db: Pick<Pool, "query">, input: { productId: string }): Promise<Row[]> {
  const result = await db.query<Row>(
    `SELECT ${VARIANT_COLUMNS} FROM product_variants
     WHERE product_id = $1 AND deleted_at IS NULL ORDER BY position, created_at, id`,
    [input.productId],
  );
  return result.rows;
}

// ---------------------------------------------------------------------------
// A4 — store_settings (solo price_rounding_step tiene efecto en el resolver)
// ---------------------------------------------------------------------------

type SettingsUpdate = z.output<typeof settingsUpdateSchema>;

export async function updateSettings(
  c: PoolClient,
  input: SettingsUpdate,
  actor: AdminActor,
): Promise<MutationOutcome<{ priceRoundingStep: string }>> {
  const current = await c.query<{ price_rounding_step: string }>(
    `SELECT price_rounding_step::text AS price_rounding_step FROM store_settings FOR UPDATE`,
  );
  const before = { priceRoundingStep: current.rows[0].price_rounding_step };
  const updated = await c.query<{ price_rounding_step: string }>(
    `UPDATE store_settings SET price_rounding_step = $1, updated_by = $2
     RETURNING price_rounding_step::text AS price_rounding_step`,
    [input.priceRoundingStep, actor.userId],
  );
  const after = { priceRoundingStep: updated.rows[0].price_rounding_step };
  return { entityId: null, before, after, data: after };
}

export type SettingsView = {
  priceRoundingStep: string;
  /** Solo lectura: NO alimentan el resolver (spec A4). */
  resellerDiscountPct: string;
  minMarginPct: string;
};

export async function readSettings(db: Pick<Pool, "query">): Promise<SettingsView> {
  const result = await db.query<{ step: string; reseller: string; margin: string }>(
    `SELECT price_rounding_step::text AS step, reseller_discount_pct::text AS reseller, min_margin_pct::text AS margin
     FROM store_settings`,
  );
  const row = result.rows[0];
  return { priceRoundingStep: row.step, resellerDiscountPct: row.reseller, minMarginPct: row.margin };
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
