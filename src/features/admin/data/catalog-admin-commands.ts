import type { z } from "zod";
import {
  AdminValidationError,
  runAdminAction,
  runAdminMutation,
  runAdminRead,
  type ActionResult,
  type AdminDeps,
} from "./admin-mutation";
import * as ops from "./catalog-admin-ops";
import {
  assertVariantPolicy,
  categoryCreateSchema,
  categoryUpdateSchema,
  fxPublishSchema,
  idSchema,
  pageSchema,
  productCoverImportSchema,
  productCoverSchema,
  productCoverSignSchema,
  productCreateSchema,
  productListSchema,
  productProviderImagesListSchema,
  productUpdateSchema,
  selectProductProviderImageSchema,
  settingsUpdateSchema,
  variantCreateSchema,
  variantDeleteSchema,
  variantListSchema,
  variantReorderSchema,
  variantUpdateSchema,
} from "./catalog-schemas";
import { IMAGE_UPLOAD_NOT_CONFIGURED, VALIDATION_FAILED } from "../../../lib/errors/codes";
import {
  CLOUDINARY_IMAGE_MAX_BYTES,
  CLOUDINARY_PRODUCT_FORMATS,
  PRODUCT_DESCRIPTION_HTML_MAX_BYTES,
} from "../../../lib/html/constants";
import { signCloudinaryUpload } from "../../../lib/cloudinary/sign-upload";
import { uploadImageBufferToCloudinary } from "../../../lib/cloudinary/upload-server";
import { downloadSafeImage } from "../../../lib/net/safe-image-fetch";
import { assertHtmlBytesWithinLimit } from "./content-pages-schemas";
import { BusinessError } from "../../../lib/errors/problem";

/**
 * Comandos admin del catálogo (A1–A4 + A-FX) ligados a un `AdminDeps`. Las Server Actions
 * (`../actions/*`) los instancian con las dependencias reales; los tests, con un pool de prueba.
 */
export function catalogCommands(deps: AdminDeps) {
  return {
    // A1 — categorías (CRUD con soft-delete)
    createCategory: (raw: unknown) =>
      runAdminMutation(deps, raw, {
        action: "catalog.category.create", entityType: "category", invalidate: null,
        schema: categoryCreateSchema, mutate: (c, input) => ops.createCategory(c, input),
      }),
    updateCategory: (raw: unknown) =>
      runAdminMutation(deps, raw, {
        action: "catalog.category.update", entityType: "category", invalidate: null,
        schema: categoryUpdateSchema, mutate: (c, input) => ops.updateCategory(c, input),
      }),
    deleteCategory: (raw: unknown) =>
      runAdminMutation(deps, raw, {
        action: "catalog.category.delete", entityType: "category", invalidate: null,
        schema: idSchema, mutate: (c, input) => ops.softDeleteCategory(c, input),
      }),
    listCategories: (raw: unknown) => listWith(deps, "catalog.category.list", raw, (db, page) => ops.listCategories(db, page)),
    listCategoryOptions: (raw: unknown) =>
      runAdminRead(deps, "catalog.category.options", (db) => ops.listCategoryOptions(db)),

    // A2 — productos (+ cover por public_id)
    createProduct: (raw: unknown) =>
      runAdminMutation(deps, raw, {
        action: "catalog.product.create", entityType: "product", invalidate: null,
        precheck: (input) => {
          assertHtmlBytesWithinLimit(input, "descriptionHtml", PRODUCT_DESCRIPTION_HTML_MAX_BYTES);
          assertHtmlBytesWithinLimit(input, "requirementsHtml", PRODUCT_DESCRIPTION_HTML_MAX_BYTES);
          assertHtmlBytesWithinLimit(input, "instructionsHtml", PRODUCT_DESCRIPTION_HTML_MAX_BYTES);
        },
        schema: productCreateSchema, mutate: (c, input) => ops.createProduct(c, input),
      }),
    updateProduct: (raw: unknown) =>
      runAdminMutation(deps, raw, {
        action: "catalog.product.update", entityType: "product", invalidate: null,
        precheck: (input) => {
          assertHtmlBytesWithinLimit(input, "descriptionHtml", PRODUCT_DESCRIPTION_HTML_MAX_BYTES);
          assertHtmlBytesWithinLimit(input, "requirementsHtml", PRODUCT_DESCRIPTION_HTML_MAX_BYTES);
          assertHtmlBytesWithinLimit(input, "instructionsHtml", PRODUCT_DESCRIPTION_HTML_MAX_BYTES);
        },
        schema: productUpdateSchema, mutate: (c, input) => ops.updateProduct(c, input),
      }),
    deleteProduct: (raw: unknown) =>
      runAdminMutation(deps, raw, {
        action: "catalog.product.delete", entityType: "product", invalidate: null,
        schema: idSchema, mutate: (c, input) => ops.softDeleteProduct(c, input),
      }),
    setProductCover: (raw: unknown) =>
      runAdminMutation(deps, raw, {
        action: "catalog.product.cover", entityType: "product", invalidate: null,
        schema: productCoverSchema, mutate: (c, input) => ops.setProductCover(c, input),
      }),
    selectProductProviderImage: (raw: unknown) =>
      runAdminMutation(deps, raw, {
        action: "catalog.product.provider-image.select", entityType: "product", invalidate: null,
        schema: selectProductProviderImageSchema, mutate: (c, input) => ops.selectProductProviderImage(c, input),
      }),
    signProductCoverUpload: (raw: unknown) =>
      runAdminMutation(deps, raw, {
        action: "catalog.product.cover.sign", entityType: "product", invalidate: null,
        schema: productCoverSignSchema,
        mutate: async () => {
          const signed = signCloudinaryUpload({
            folderSuffix: "products",
            allowedFormats: CLOUDINARY_PRODUCT_FORMATS,
            maxFileSize: CLOUDINARY_IMAGE_MAX_BYTES,
          });
          if (!signed) throw new BusinessError(IMAGE_UPLOAD_NOT_CONFIGURED);
          return {
            entityId: null,
            before: null,
            after: {
              cloudName: signed.cloudName,
              folder: signed.folder,
              allowedFormats: signed.allowedFormats,
              maxFileSize: signed.maxFileSize,
              timestamp: signed.timestamp,
            },
            data: signed,
          };
        },
      }),
    importProductCoverFromUrl: (raw: unknown) => {
      let imported: Awaited<ReturnType<typeof uploadImageBufferToCloudinary>> | null = null;
      let targetProductId: string | null = null;
      return runAdminAction(deps, {
        action: "catalog.product.cover.import",
        entityType: "product",
        rateLimit: { key: (session) => `admin:cover_import:${session.userId}`, limit: 10, windowMs: 60_000 },
        run: async () => {
          const parsed = productCoverImportSchema.safeParse(raw);
          if (!parsed.success) {
            const fields: Record<string, string[]> = {};
            for (const issue of parsed.error.issues) {
              const key = issue.path.length > 0 ? issue.path.join(".") : "_";
              (fields[key] ??= []).push(issue.code);
            }
            throw new AdminValidationError(fields, VALIDATION_FAILED);
          }
          const image = await downloadSafeImage(parsed.data.url, { maxBytes: CLOUDINARY_IMAGE_MAX_BYTES });
          imported = await uploadImageBufferToCloudinary({
            buffer: image.buffer,
            contentType: image.contentType,
            format: image.format,
          });
          targetProductId = parsed.data.productId ?? null;
          return {
            data: {
              publicId: imported.publicId,
              version: imported.version,
              width: imported.width,
              height: imported.height,
              format: imported.format,
              secureUrl: imported.secureUrl,
            },
            after: {
              publicId: imported.publicId,
              version: imported.version,
              width: imported.width,
              height: imported.height,
              format: imported.format,
              productId: targetProductId,
            },
          };
        },
        mutate: async (client) => {
          if (targetProductId === null || imported === null) return;
          await ops.setProductCover(client, {
            productId: targetProductId,
            publicId: imported.publicId,
            version: imported.version,
            width: imported.width,
            height: imported.height,
            format: imported.format,
          });
        },
      });
    },
    listProducts: (raw: unknown) =>
      listWithInput(deps, "catalog.product.list", raw, productListSchema, (db, input) => ops.listProducts(db, input)),
    getProduct: (raw: unknown) =>
      listWithInput(deps, "catalog.product.get", raw, idSchema, (db, input) => ops.getProduct(db, input)),
    listProductProviderImages: (raw: unknown) =>
      listWithInput(
        deps,
        "catalog.product.provider-image.list",
        raw,
        productProviderImagesListSchema,
        (db, input) => ops.listProductProviderImages(db, input),
      ),

    // A3 — variantes: precios cambian lo que ven los compradores → invalida catalog:price
    createVariant: (raw: unknown) =>
      runAdminMutation(deps, raw, {
        action: "catalog.variant.create", entityType: "variant", invalidate: "price",
        precheck: assertVariantPolicy, schema: variantCreateSchema, mutate: (c, input) => ops.createVariant(c, input),
      }),
    updateVariant: (raw: unknown) =>
      runAdminMutation(deps, raw, {
        action: "catalog.variant.update", entityType: "variant", invalidate: "price",
        precheck: assertVariantPolicy, schema: variantUpdateSchema, mutate: (c, input) => ops.updateVariant(c, input),
      }),
    deleteVariant: (raw: unknown) =>
      runAdminMutation(deps, raw, {
        action: "catalog.variant.delete", entityType: "variant", invalidate: "price",
        precheck: assertVariantPolicy, schema: variantDeleteSchema, mutate: (c, input) => ops.deleteVariant(c, input),
      }),
    reorderVariants: (raw: unknown) =>
      runAdminMutation(deps, raw, {
        action: "catalog.variant.reorder", entityType: "variant", invalidate: "price",
        precheck: assertVariantPolicy, schema: variantReorderSchema, mutate: (c, input) => ops.reorderVariants(c, input),
      }),
    listVariants: (raw: unknown) =>
      runAdminRead(deps, "catalog.variant.list", async (db) => {
        const parsed = variantListSchema.safeParse(raw);
        if (!parsed.success) throw new BusinessError(VALIDATION_FAILED);
        return ops.listVariants(db, parsed.data);
      }),

    // A4 — settings (price_rounding_step)
    updateSettings: (raw: unknown) =>
      runAdminMutation(deps, raw, {
        action: "catalog.settings.update", entityType: "store_settings", invalidate: "price",
        schema: settingsUpdateSchema, mutate: (c, input, actor) => ops.updateSettings(c, input, actor),
      }),
    readSettings: () => runAdminRead(deps, "catalog.settings.read", (db) => ops.readSettings(db)),

    // A-FX — tipo de cambio USD→BOB (append-only)
    publishFxRate: (raw: unknown) =>
      runAdminMutation(deps, raw, {
        action: "catalog.fx.publish", entityType: "exchange_rate", invalidate: "fx",
        schema: fxPublishSchema, mutate: (c, input, actor) => ops.publishFxRate(c, input, actor),
      }),
    listFxRates: () => runAdminRead(deps, "catalog.fx.list", (db) => ops.listFxRates(db)),
  };
}

export type CatalogCommands = ReturnType<typeof catalogCommands>;

type ReadDb = Parameters<Parameters<typeof runAdminRead>[2]>[0];

async function listWith<T>(
  deps: AdminDeps,
  action: string,
  raw: unknown,
  read: (db: ReadDb, page: number) => Promise<T>,
): Promise<ActionResult<T>> {
  return listWithInput(deps, action, raw, pageSchema, (db, input) => read(db, input.page));
}

/** Igual que `listWith`, pero el input parseado llega completo (filtros de productos). */
async function listWithInput<S extends z.ZodType, T>(
  deps: AdminDeps,
  action: string,
  raw: unknown,
  schema: S,
  read: (db: ReadDb, input: z.output<S>) => Promise<T>,
): Promise<ActionResult<T>> {
  return runAdminRead(deps, action, async (db) => {
    const parsed = schema.safeParse(raw ?? {});
    if (!parsed.success) throw new BusinessError(VALIDATION_FAILED);
    return read(db, parsed.data);
  });
}
