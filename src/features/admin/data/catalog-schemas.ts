import { z } from "zod";
import { VARIANT_POLICY_VIOLATION } from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import { PRODUCT_DESCRIPTION_HTML_MAX_BYTES } from "../../../lib/html/constants";
import { CATEGORY_ICON_IDS } from "../../../../data/home-editable";

/**
 * Allowlist de escritura del catálogo: `strictObject` en todo — un campo no listado es un error
 * (nunca se pasa el body entero al SQL). Montos/márgenes viajan como string decimal.
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const PUBLIC_ID_RE = /^[A-Za-z0-9][A-Za-z0-9/_-]{0,199}$/;

export const uuid = z.string().regex(UUID_RE);
const slug = z.string().min(1).max(120).regex(SLUG_RE);
const shortText = (max: number) => z.string().trim().min(1).max(max);
const longText = z.string().trim().max(5000);
const position = z.number().int().min(0).max(100_000);
const status = z.enum(["active", "hidden"]);

/** Descripción opcional de categoría (texto plano, allowlist). */
const categoryDescription = z.string().trim().max(2000).nullable().optional();

/** Ícono SVG de categoría (S7): obligatorio al crear, opcional al editar. */
const categoryIcon = z.enum(CATEGORY_ICON_IDS);

/** URL https absoluta para imagen de categoría (Cloudinary o externa). */
const categoryImageUrl = z
  .string()
  .trim()
  .max(500)
  .refine((value) => {
    if (/\s/.test(value)) return false;
    try {
      const parsed = new URL(value);
      return parsed.protocol === "https:" && parsed.hostname.length > 0;
    } catch {
      return false;
    }
  }, "https url")
  .nullable()
  .optional();

// numeric(14,2) monto de venta; numeric(8,4) margen %; numeric(14,4) costo; numeric(14,6) tasa.
const amount = z.string().regex(/^\d{1,12}(\.\d{1,2})?$/);
const marginPct = z.string().regex(/^\d{1,4}(\.\d{1,4})?$/);
const costAmount = z.string().regex(/^\d{1,10}(\.\d{1,4})?$/);
const fxRate = z.string().regex(/^\d{1,8}(\.\d{1,6})?$/);
const roundingStep = z.string().regex(/^\d{1,4}(\.\d{1,2})?$/);

const isPositive = (value: string): boolean => Number(value) > 0;

/**
 * Un slot es manual (monto) o derivado (margen). Derivado NO acepta `amount`: el importe calculado
 * nunca se persiste (spec §2); el resolver lo calcula al leer.
 */
/** Manual exige monto > 0; derivado exige margen 0..1000 (AC-PRECIOS-1). */
export const slotSchema = z.discriminatedUnion("mode", [
  z.strictObject({ mode: z.literal("manual"), amount: amount.refine(isPositive, "monto > 0") }),
  z.strictObject({
    mode: z.literal("derived"),
    marginPct: marginPct.refine((v) => Number(v) <= 1000, "margen 0..1000"),
  }),
]);
export type SlotInput = z.infer<typeof slotSchema>;

/** S2: los slots de precio se editan solo en USD; BOB es vista calculada. */
export const slotsSchema = z.strictObject({
  clientUsd: slotSchema.optional(),
  resellerUsd: slotSchema.optional(),
});

// ---- A1 categorías ----------------------------------------------------------

export const categoryCreateSchema = z.strictObject({
  name: shortText(80),
  slug,
  position: position.optional(),
  status: status.optional(),
  description: categoryDescription,
  imageUrl: categoryImageUrl,
  imagePublicId: z.string().regex(PUBLIC_ID_RE).nullable().optional(),
  icon: categoryIcon,
});

export const categoryUpdateSchema = z.strictObject({
  id: uuid,
  name: shortText(80).optional(),
  slug: slug.optional(),
  position: position.optional(),
  status: status.optional(),
  description: categoryDescription,
  imageUrl: categoryImageUrl,
  imagePublicId: z.string().regex(PUBLIC_ID_RE).nullable().optional(),
  icon: categoryIcon.optional(),
});

export const idSchema = z.strictObject({ id: uuid });

export const pageSchema = z.strictObject({ page: z.number().int().min(1).max(500).default(1) });

/**
 * Listado de productos con filtros server-side (AC-PROD-02). `q` se compara con `strpos`, no con
 * `LIKE`: `%`/`_` del usuario son texto literal, nunca comodines.
 */
export const productListSchema = z.strictObject({
  page: z.number().int().min(1).max(500).default(1),
  q: z.string().trim().min(1).max(120).optional(),
  status: z.enum(["active", "hidden"]).optional(),
  category: z.union([z.literal("all"), z.literal("none"), uuid]).optional(),
});

// ---- A2 productos -----------------------------------------------------------

const contentTitle = z
  .string()
  .trim()
  .max(120)
  .nullable()
  .transform((value) => (value === null || value === "" ? null : value));

const productFields = {
  categoryId: uuid.nullable(),
  title: shortText(160),
  slug,
  descriptionHtml: z.string().max(PRODUCT_DESCRIPTION_HTML_MAX_BYTES).nullable(),
  requirements: longText.nullable(),
  requirementsHtml: z.string().max(PRODUCT_DESCRIPTION_HTML_MAX_BYTES).nullable(),
  requirementsTitle: contentTitle,
  instructions: longText.nullable(),
  instructionsHtml: z.string().max(PRODUCT_DESCRIPTION_HTML_MAX_BYTES).nullable(),
  instructionsTitle: contentTitle,
  isFeatured: z.boolean(),
  position,
  status,
};

export const manualFulfillmentTypeSchema = z.enum(["account_pool", "code_pool", "manual_topup"]);
export type ManualFulfillmentType = z.infer<typeof manualFulfillmentTypeSchema>;

const productCategoryIds = z.array(uuid).max(50);

const fulfillment = z.enum(["own_stock", "manual_chat"]);

/**
 * Variante única de `account_pool`/`code_pool`. El modo de entrega se elige solo acá (omitido =
 * `manual_chat`) y queda fijo: los esquemas de edición no lo admiten. Sin `stockQuantity`:
 * manual nace ilimitado e inmediata cuenta las unidades cargadas.
 */
const initialVariantSchema = z
  .strictObject({
    fulfillmentType: fulfillment.optional(),
    slots: slotsSchema.optional(),
    costAmount: costAmount.nullable().optional(),
    costCurrency: z.literal("USD").nullable().optional(),
  })
  .refine((v) => (v.costAmount == null) === (v.costCurrency == null), {
    path: ["costAmount"],
    message: "cost pair",
  });

export const productCreateSchema = z
  .strictObject({
    title: productFields.title,
    slug: productFields.slug,
    manualFulfillmentType: manualFulfillmentTypeSchema.nullable().optional(),
    categoryId: productFields.categoryId.optional(),
    categoryIds: productCategoryIds.optional(),
    coverCategoryId: uuid.nullable().optional(),
    inputSchema: z.unknown().optional(),
    descriptionHtml: productFields.descriptionHtml.optional(),
    requirements: productFields.requirements.optional(),
    requirementsHtml: productFields.requirementsHtml.optional(),
    requirementsTitle: productFields.requirementsTitle.optional(),
    instructions: productFields.instructions.optional(),
    instructionsHtml: productFields.instructionsHtml.optional(),
    instructionsTitle: productFields.instructionsTitle.optional(),
    isFeatured: productFields.isFeatured.optional(),
    position: productFields.position.optional(),
    status: productFields.status.optional(),
    initialVariant: initialVariantSchema.optional(),
  })
  .superRefine((value, ctx) => {
    const needsInitialVariant =
      value.manualFulfillmentType === "account_pool" || value.manualFulfillmentType === "code_pool";
    if (needsInitialVariant && value.initialVariant === undefined) {
      ctx.addIssue({ code: "custom", path: ["initialVariant"], message: "required" });
    }
    if (!needsInitialVariant && value.initialVariant !== undefined) {
      ctx.addIssue({ code: "custom", path: ["initialVariant"], message: "unexpected" });
    }
  });

export const productUpdateSchema = z.strictObject({
  id: uuid,
  title: productFields.title.optional(),
  slug: productFields.slug.optional(),
  manualFulfillmentType: manualFulfillmentTypeSchema.nullable().optional(),
  categoryId: productFields.categoryId.optional(),
  categoryIds: productCategoryIds.optional(),
  coverCategoryId: uuid.nullable().optional(),
  inputSchema: z.unknown().optional(),
  descriptionHtml: productFields.descriptionHtml.optional(),
  requirements: productFields.requirements.optional(),
  requirementsHtml: productFields.requirementsHtml.optional(),
  requirementsTitle: productFields.requirementsTitle.optional(),
  instructions: productFields.instructions.optional(),
  instructionsHtml: productFields.instructionsHtml.optional(),
  instructionsTitle: productFields.instructionsTitle.optional(),
  isFeatured: productFields.isFeatured.optional(),
  position: productFields.position.optional(),
  status: productFields.status.optional(),
});

/** Firma de subida de portada de producto (carpeta products en Cloudinary). */
export const productCoverSignSchema = z.strictObject({});

const productCoverImportUrl = z
  .string()
  .trim()
  .min(1)
  .max(2048)
  .refine((value) => {
    if (/\s/.test(value)) return false;
    try {
      const parsed = new URL(value);
      return parsed.protocol === "https:" && parsed.username === "" && parsed.password === "" && parsed.hostname !== "";
    } catch {
      return false;
    }
  });

/** Importa una portada desde URL https: el servidor descarga y sube a Cloudinary. */
export const productCoverImportSchema = z.strictObject({
  url: productCoverImportUrl,
  productId: uuid.optional(),
});

/** Cover por `public_id` de Cloudinary ya subido; sin widget de upload y sin borrar imágenes. */
export const productCoverSchema = z.strictObject({
  productId: uuid,
  publicId: z.string().regex(PUBLIC_ID_RE),
  version: z.number().int().min(0).nullable().optional(),
  width: z.number().int().min(1).max(20_000).nullable().optional(),
  height: z.number().int().min(1).max(20_000).nullable().optional(),
  format: z.string().regex(/^[a-z0-9]{2,5}$/).nullable().optional(),
});

export const productProviderImagesListSchema = z.strictObject({
  productId: uuid,
  page: z.number().int().min(1).max(500).default(1),
});

export const selectProductProviderImageSchema = z.strictObject({
  productId: uuid,
  imageId: uuid,
});

// ---- A3 variantes -----------------------------------------------------------

const costCurrency = z.literal("USD");
/** Stock numérico de entrega manual; NULL = sin tope. Entero ≥ 0. */
const stockQuantity = z.number().int().min(0).nullable();

const variantBase = {
  name: shortText(120),
  fulfillmentType: fulfillment,
  isEnabled: z.boolean(),
  position,
  slots: slotsSchema,
  // `unknown` + chequeo aparte: un input_schema roto debe salir como INPUT_SCHEMA_INVALID, no VALIDATION_FAILED.
  inputSchema: z.unknown(),
  costAmount: costAmount.nullable(),
  costCurrency: costCurrency.nullable(),
  stockQuantity,
};

export const variantCreateSchema = z
  .strictObject({
    productId: uuid,
    name: variantBase.name,
    fulfillmentType: variantBase.fulfillmentType.optional(),
    isEnabled: variantBase.isEnabled.optional(),
    position: variantBase.position.optional(),
    slots: variantBase.slots.optional(),
    inputSchema: variantBase.inputSchema.optional(),
    costAmount: variantBase.costAmount.optional(),
    costCurrency: variantBase.costCurrency.optional(),
    stockQuantity: variantBase.stockQuantity.optional(),
  })
  .refine((v) => (v.costAmount == null) === (v.costCurrency == null), {
    path: ["costAmount"],
    message: "cost pair",
  })
  .refine(
    (v) =>
      v.fulfillmentType === undefined ||
      v.fulfillmentType === "manual_chat" ||
      v.stockQuantity === undefined ||
      v.stockQuantity === null,
    { path: ["stockQuantity"], message: "solo manual_chat" },
  );

export const variantUpdateSchema = z
  .strictObject({
    id: uuid,
    name: variantBase.name.optional(),
    isEnabled: variantBase.isEnabled.optional(),
    position: variantBase.position.optional(),
    slots: variantBase.slots.optional(),
    inputSchema: variantBase.inputSchema.optional(),
    costAmount: variantBase.costAmount.optional(),
    costCurrency: variantBase.costCurrency.optional(),
    stockQuantity: variantBase.stockQuantity.optional(),
  })
  // Costo y moneda viajan juntos y ambos null o ambos con valor (ck_variant_cost_pair).
  .refine(
    (v) =>
      (v.costAmount === undefined) === (v.costCurrency === undefined) &&
      (v.costAmount == null) === (v.costCurrency == null),
    { path: ["costAmount"], message: "cost pair" },
  );

export const variantListSchema = z.strictObject({ productId: uuid });

export const variantDeleteSchema = z.strictObject({ id: uuid });

export const variantReorderSchema = z.strictObject({
  productId: uuid,
  variantIds: z.array(uuid).min(1).max(500),
});

/**
 * Política de variantes (A3): lo de proveedor/comisión es de la superficie Vemper. Se revisa sobre el
 * input CRUDO para devolver VARIANT_POLICY_VIOLATION (y no un genérico "campo desconocido").
 */
export function assertVariantPolicy(raw: unknown): void {
  if (typeof raw !== "object" || raw === null) return;
  for (const [key, value] of Object.entries(raw)) {
    const normalized = key.toLowerCase().replace(/_/g, "");
    const isProviderOrCommission = normalized.startsWith("provider") || normalized.includes("commission");
    const isNonFixedPriceMode = normalized === "pricemode" && value !== "fixed";
    const isProviderFulfillment =
      normalized === "fulfillmenttype" && typeof value === "string" && value.startsWith("provider_");
    if (isProviderOrCommission || isNonFixedPriceMode || isProviderFulfillment) {
      throw new BusinessError(VARIANT_POLICY_VIOLATION);
    }
  }
}

// ---- A4 settings / A-FX -----------------------------------------------------

// Perillas de precio/reserva (AC-PRECIOS-2). Allowlist estricta: cualquier otra key es error.
const pctUpTo1000 = z.string().regex(/^\d{1,4}(\.\d{1,2})?$/).refine((v) => Number(v) <= 1000, "0..1000");
const discountPct = z.string().regex(/^\d{1,2}(\.\d{1,2})?$/).refine((v) => Number(v) < 100, "0..<100");
const ttlMinutes = z.number().int().min(1).max(1440);

export const settingsUpdateSchema = z
  .strictObject({
    priceRoundingStep: roundingStep.refine(isPositive).optional(),
    minMarginPct: pctUpTo1000.optional(),
    defaultCommissionPct: pctUpTo1000.optional(),
    resellerDiscountPct: discountPct.optional(),
    reservationTtlMinutes: ttlMinutes.optional(),
  })
  .refine((v) => Object.values(v).some((value) => value !== undefined), {
    path: ["priceRoundingStep"],
    message: "al menos un ajuste",
  });

export const fxPublishSchema = z.strictObject({
  rate: fxRate.refine(isPositive),
  note: z.string().trim().min(1).max(200).optional(),
});
