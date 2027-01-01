/**
 * S1/S2 admin UI — imágenes de producto cuadradas (proveedor vs propia), cero miniaturas
 * en tablas admin, y alta/edición de Códigos/Cuentas con variante única interna.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  SINGLE_VARIANT_NAME,
  buildInitialVariantPayload,
  createdProductTab,
  buildVariantPayload,
  emptyVariantDraft,
  isSingleAutomaticManualType,
} from "../../src/features/admin/lib/admin-product-draft.ts";
import { productCreateSchema } from "../../src/features/admin/data/catalog-schemas.ts";

const DRAWER = readFileSync("src/features/admin/components/admin-product-drawer.tsx", "utf8");
const VARIANTS = readFileSync("src/features/admin/components/admin-product-variants.tsx", "utf8");
const PRICING = readFileSync("src/features/admin/components/admin-pricing-fields.tsx", "utf8");
const TABLE = readFileSync("src/features/admin/components/admin-product-table.tsx", "utf8");
const VIEW = readFileSync("src/features/admin/components/admin-products-view.tsx", "utf8");
const FILTERS = readFileSync("src/features/admin/components/admin-product-filters.tsx", "utf8");
const OPS = readFileSync("src/features/admin/data/catalog-admin-ops.ts", "utf8");

test("S1: tabla y listado admin de productos no tienen columna Imagen ni miniaturas", () => {
  assert.doesNotMatch(TABLE, />\s*Imagen\s*</);
  assert.doesNotMatch(TABLE, /<img\b|<Image\b|next\/image/);
  assert.doesNotMatch(TABLE, /productImageSrc|coverSrc/);
  assert.doesNotMatch(VIEW, /<img\b|<Image\b|productImageSrc|coverSrc/);
  assert.doesNotMatch(FILTERS, /<img\b|<Image\b/);
});

test("S1: editor distingue imágenes de proveedor (grid cuadrada + portada) de una imagen propia cuadrada", () => {
  // Proveedor: lista paginada completa, grid 1:1 y selección de portada con feedback.
  assert.match(DRAWER, /listProductProviderImagesAction/);
  assert.match(DRAWER, /selectProductProviderImageAction/);
  assert.match(DRAWER, /totalPages/);
  assert.match(DRAWER, /hasProviderImages/);
  assert.match(DRAWER, /admin-provider-images-grid/);
  assert.match(DRAWER, /grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4/);
  assert.match(DRAWER, /admin-provider-image-preview/);
  assert.match(DRAWER, /aspect-square/);
  assert.match(DRAWER, /object-cover/);
  assert.match(DRAWER, /type="radio"/);
  assert.match(DRAWER, /selectProviderCover\(image\.id\)/);
  assert.match(DRAWER, /image\.isCover \|\| image\.isEffectiveCover/);
  assert.match(DRAWER, /providerImageCoverLabel\(image\)/);
  assert.match(DRAWER, /providerCoverNotice/);
  assert.match(DRAWER, /providerCoverError/);

  // Rama propia (sin imágenes de proveedor): una sola imagen, preview cuadrada 1:1.
  assert.match(DRAWER, /admin-product-image-preview[\s\S]{0,220}aspect-square/);
  assert.match(DRAWER, /width=\{160\}[\s\S]{0,120}height=\{160\}/);
  assert.match(DRAWER, /Una sola imagen propia en formato cuadrado/);

  // La subida/import/guardado propios viven en la rama sin imágenes de proveedor.
  const providerBranchStart = DRAWER.indexOf(") : hasProviderImages ? (");
  const ownBranchStart = DRAWER.indexOf(") : (\n              <>\n                {coverError");
  assert.ok(providerBranchStart > 0 && ownBranchStart > providerBranchStart);
  const providerBranch = DRAWER.slice(providerBranchStart, ownBranchStart);
  assert.doesNotMatch(providerBranch, /Subir imagen|Importar URL|Guardar imagen|type="file"|type="url"/);
  const ownBranch = DRAWER.slice(ownBranchStart, DRAWER.indexOf("</section>", ownBranchStart));
  assert.match(ownBranch, /Subir imagen/);
  assert.match(ownBranch, /Importar URL/);
  assert.match(ownBranch, /Guardar imagen/);

  // La portada de categoría es horizontal (16:9) según S3 de antifraude-pagina-propia-y-miniaturas.
  assert.match(DRAWER, /admin-product-cover-preview[\s\S]{0,200}aspect-video/);
});

test("S2: creación de Códigos/Cuentas pide precio y modo de entrega y crea la variante única", () => {
  assert.equal(isSingleAutomaticManualType("account_pool"), true);
  assert.equal(isSingleAutomaticManualType("code_pool"), true);
  assert.equal(isSingleAutomaticManualType("manual_topup"), false);
  assert.equal(isSingleAutomaticManualType(null), false);
  assert.equal(SINGLE_VARIANT_NAME, "Estándar");

  assert.match(DRAWER, /showInitialVariant/);
  assert.match(DRAWER, /admin-product-initial-variant/);
  assert.doesNotMatch(DRAWER, /admin-product-initial-stock/);
  assert.match(DRAWER, /admin-product-delivery-mode/);
  assert.match(DRAWER, /Paso 1 de 2 · Publicación y entrega/);
  assert.match(DRAWER, /Paso 2 de 2 · Variante y stock/);
  assert.match(DRAWER, /Paso 2 · Variante y stock/);
  assert.match(DRAWER, /AdminSingleCredentialField/);
  assert.doesNotMatch(DRAWER, /min=\{0\}/);
  assert.match(DRAWER, /required\s*\n?\s*aria-required="true"/);
  assert.match(DRAWER, /buildInitialVariantPayload\(draft\.initialVariant, draft\.deliveryMode, /);
  assert.match(DRAWER, /initialVariant: initialVariantPayload/);
  assert.match(PRICING, /PRICING_FIELDS\.map/);
  assert.match(DRAWER, /<AdminPricingFields/);
  assert.match(PRICING, /previewFinalPrice/);
  // Tras crear uno manual, no redirige a un paso obligatorio de variantes; uno inmediato va a cargar stock.
  assert.equal(createdProductTab("manual_chat"), "product");
  assert.equal(createdProductTab(null), "variants");
  assert.equal(createdProductTab("own_stock"), "variants");
  assert.match(DRAWER, /if \(createdMode === "manual_chat"\) \{/);
  assert.match(DRAWER, /router\.replace\(`\/admin\/productos\/\$\{created\.id\}\$\{query\}`\)/);

  // Ops: una sola variante interna «Estándar» con el modo elegido, sin tope y con slots en la misma transacción.
  assert.match(OPS, /hasSingleAutomaticVariant/);
  assert.match(OPS, /name: "Estándar"/);
  assert.match(OPS, /initialVariant\.fulfillmentType \?\? "manual_chat"/);
  assert.match(OPS, /isEnabled: false/);
  assert.match(OPS, /stockQuantity: null,\s+pricing: initialVariant\.pricing/);
  assert.match(OPS, /if \(active\.rows\.some\(\(row\) => row\.fulfillment_type === "manual_chat"\)\) \{\s+throw new BusinessError\(VARIANT_POLICY_VIOLATION\);/);
  assert.match(OPS, /isInternalPoolProductType\(product\.rows\[0\]\.manual_fulfillment_type\)/);
  assert.match(OPS, /isInternalPoolProductType\(locked\.rows\[0\]\.manual_fulfillment_type\)/);
});

test("S2/S4/S6: UI de variantes para Códigos/Cuentas manuales conserva «Estándar» y permite variantes-unidad en inmediatos", () => {
  assert.match(VARIANTS, /const isSingleAutomatic =/);
  assert.doesNotMatch(VARIANTS, /stockRequired/);
  assert.match(VARIANTS, /editsStockQuantity\(manualFulfillmentType, editing\)/);
  assert.match(VARIANTS, /const canCreate =[\s\S]{0,80}!isSingleAutomatic/);
  assert.match(VARIANTS, /draggable=\{!isSingleAutomatic\}/);
  assert.match(VARIANTS, /\{!isSingleAutomatic \? \(/);
  assert.doesNotMatch(VARIANTS, /!isSingleAutomatic && variant\.fulfillmentType === "own_stock"/);
  assert.match(VARIANTS, /Variante única «Estándar»/);
  assert.match(VARIANTS, /Duplicar/);
  assert.match(VARIANTS, /AdminSingleCredentialField/);
  assert.match(VARIANTS, /admin-variant-stock-quantity/);
  assert.match(VARIANTS, /placeholder="Vacío = sin tope"/);
  assert.doesNotMatch(VARIANTS, /required=\{stockRequired\}/);
  // manual_topup conserva su copy de stock opcional.
  assert.match(VARIANTS, /Vacío deja el stock sin tope/);
});

test("S2: payload de variante única exige modo de entrega, omite stock y normaliza costo base y recargos", () => {
  const draft = emptyVariantDraft();
  draft.name = "Ignorado";
  draft.pricing.baseUsd = " 70 ";
  draft.pricing.markups.boliviaReseller = " 15 ";

  const missing = buildInitialVariantPayload(draft, "");
  assert.equal(missing.ok, false);
  if (!missing.ok) assert.match(missing.message, /Elegí el modo de entrega/);

  // La validación de stock numérico sigue viva en la edición de variantes.
  const negative = buildVariantPayload({ ...draft, stockQuantity: "-1" }, { withStockQuantity: true });
  assert.equal(negative.ok, false);

  const decimal = buildVariantPayload({ ...draft, stockQuantity: "1.5" }, { withStockQuantity: true });
  assert.equal(decimal.ok, false);

  const zero = buildInitialVariantPayload({ ...draft, stockQuantity: "0" }, "manual_chat");
  assert.equal(zero.ok, true);
  if (!zero.ok) return;
  assert.equal("stockQuantity" in zero.payload, false);
  assert.equal(zero.payload.fulfillmentType, "manual_chat");
  assert.equal("costAmount" in zero.payload, false);
  assert.deepEqual(zero.payload.pricing, { baseUsd: "70", markups: { boliviaClient: "", boliviaReseller: "15", foreignClient: "", foreignReseller: "" } });
  assert.equal("name" in zero.payload, false, "el servidor fija el nombre «Estándar»");
  assert.equal("isEnabled" in zero.payload, false);

  const manualTopupOptional = buildVariantPayload(
    { ...draft, stockQuantity: "" },
    { withStockQuantity: true, requireStockQuantity: false },
  );
  assert.equal(manualTopupOptional.ok, true);
  if (manualTopupOptional.ok) assert.equal(manualTopupOptional.payload.stockQuantity, null);

  const schema = productCreateSchema.safeParse({
    title: "Cuenta",
    slug: "cuenta",
    manualFulfillmentType: "account_pool",
    initialVariant: { fulfillmentType: "manual_chat", pricing: { baseUsd: "9.99" } },
  });
  assert.equal(schema.success, true);
});
