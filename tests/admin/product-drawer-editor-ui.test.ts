/**
 * T3 — S1..S5 UI admin estilo Shopify: multi-categoría y portada de categoría,
 * entrega bloqueada + 0 variantes, variante limpia (costo USD, margen con precio en
 * vivo, orden por arrastre), campos del comprador a nivel producto, import sin
 * archivos y helpers puros de borrador/preview/CSV.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { filterCategoryOptions, normalizeCategorySearch } from "../../src/features/admin/lib/category-combobox.ts";
import {
  accountPoolHasPartialRow,
  accountPoolReadyCount,
  buildVariantPayload,
  countCodePoolLines,
  emptyVariantDraft,
  formatPreviewMoney,
  inputSchemaClientError,
  previewDerivedPrice,
  providerImageCoverLabel,
  serializeAccountPoolRows,
} from "../../src/features/admin/lib/admin-product-draft.ts";

const DRAWER = readFileSync("src/features/admin/components/admin-product-drawer.tsx", "utf8");
const VARIANTS = readFileSync("src/features/admin/components/admin-product-variants.tsx", "utf8");
const PRICING = readFileSync("src/features/admin/components/admin-pricing-fields.tsx", "utf8");
const IMPORT_MODAL = readFileSync("src/features/admin/components/admin-import-modal.tsx", "utf8");
const OPS = readFileSync("src/features/admin/data/catalog-admin-ops.ts", "utf8");
const INVENTORY = readFileSync("src/features/admin/components/admin-inventory-view.tsx", "utf8");
const COMBOBOX = readFileSync("src/features/admin/components/admin-category-combobox.tsx", "utf8");
const VIEW = readFileSync("src/features/admin/components/admin-products-view.tsx", "utf8");
const FILTERS = readFileSync("src/features/admin/components/admin-product-filters.tsx", "utf8");
const PAGE = readFileSync("src/app/(admin)/admin/productos/page.tsx", "utf8");

test("S1: el drawer no muestra ni envía Posición ni Destacado", () => {
  assert.doesNotMatch(DRAWER, />Posición</);
  assert.doesNotMatch(DRAWER, />Destacado</);
  assert.doesNotMatch(DRAWER, /\bposition\b/);
  assert.doesNotMatch(DRAWER, /\bisFeatured\b/);
  assert.doesNotMatch(DRAWER, /type="number"[\s\S]{0,160}position/);
  assert.doesNotMatch(DRAWER, /type="checkbox"[\s\S]{0,160}isFeatured/);
});

test("S1: combobox buscable de categorías con listbox scroll limitado y Sin categoría opcional", () => {
  assert.match(COMBOBOX, /role="combobox"/);
  assert.match(COMBOBOX, /role="listbox"/);
  assert.match(COMBOBOX, /role="option"/);
  assert.match(COMBOBOX, /aria-expanded=\{open\}/);
  assert.match(COMBOBOX, /aria-controls=\{listboxId\}/);
  assert.match(COMBOBOX, /Sin categoría/);
  assert.match(COMBOBOX, /allowNone/);
  assert.match(COMBOBOX, /max-h-40/);
  assert.match(COMBOBOX, /overflow-y-auto/);
  assert.match(COMBOBOX, /ArrowDown/);
  assert.match(COMBOBOX, /ArrowUp/);
  assert.match(COMBOBOX, /Enter/);
  assert.match(COMBOBOX, /Escape/);
  assert.match(COMBOBOX, /onClick=\{\(\) => choose\(item\.id\)\}/);
  assert.match(COMBOBOX, /filterCategoryOptions/);

  assert.match(DRAWER, /import \{ AdminCategoryCombobox \}/);
  assert.match(DRAWER, /<AdminCategoryCombobox/);
  assert.match(DRAWER, /allowNone=\{false\}/);
  assert.doesNotMatch(DRAWER, /<select[\s\S]{0,300}Categoría/);

  assert.match(VIEW, /import type \{ AdminPage, CategoryOptionDTO, ProductRowDTO \}/);
  assert.match(VIEW, /categories: CategoryOptionDTO\[\]/);
  assert.doesNotMatch(VIEW, /AdminProductDrawer/);
  assert.match(FILTERS, /categories: CategoryOptionDTO\[\]/);
  assert.match(PAGE, /listCategoryOptionsAction/);
  assert.match(PAGE, /listCategoryOptionsAction\(\)/);
  assert.doesNotMatch(PAGE, /listCategoriesAction/);
  assert.match(PAGE, /categories=\{categories\.ok \? categories\.data : \[\]\}/);
});

test("S1: multi-categoría con chips (sin miniaturas), portada de categoría horizontal 16:9 e imagen propia del producto (subida/URL)", () => {
  assert.match(DRAWER, /categoryIds: string\[\]/);
  assert.match(DRAWER, /coverCategoryId: string/);
  assert.match(DRAWER, /\[\.\.\.row\.categoryIds\]/);
  assert.match(DRAWER, /data-testid="admin-product-categories"/);
  assert.match(DRAWER, /removeCategory\(category\.id\)/);
  assert.match(DRAWER, /aria-label=\{`Quitar \$\{category\.name\}`\}/);
  assert.match(DRAWER, /const addCategory = \(categoryId: string\)/);
  assert.match(DRAWER, /Categoría de portada/);
  assert.match(DRAWER, /type="radio"/);
  assert.match(DRAWER, /data-testid="admin-product-cover-preview"/);
  assert.match(DRAWER, /alt="Portada del producto"/);
  assert.match(DRAWER, /no tiene imagen/);
  assert.match(DRAWER, /Elegí al menos una para definir la portada/);
  assert.match(DRAWER, /Asigná al menos una categoría para elegir la portada/);
  assert.match(DRAWER, /coverCategoryId: prev\.coverCategoryId === "" \? categoryId/);
  assert.match(DRAWER, /prev\.coverCategoryId === categoryId \? \(nextIds\[0\] \?\? ""\)/);
  assert.match(DRAWER, /inputSchema: keepInputSchema \? normalizedInputSchema\(draft\.inputSchema\) : \[\]/);

  // S1: portada de categoría horizontal (16:9); imagen del producto (propia o de proveedor) siempre cuadrada 1:1.
  assert.match(DRAWER, /aspect-video/);
  assert.match(DRAWER, /aspect-square/);
  assert.match(DRAWER, /Imagen del producto/);
  assert.match(DRAWER, /data-testid="admin-product-image-preview"/);
  assert.match(DRAWER, /alt="Imagen del producto"/);
  assert.match(DRAWER, /productImageSrc/);
  assert.match(DRAWER, /pendingCoverPublicId/);
  assert.match(DRAWER, /type="file"/);
  assert.match(DRAWER, /type="url"/);
  assert.match(DRAWER, /Subir imagen/);
  assert.match(DRAWER, /Importar URL/);
  assert.match(DRAWER, /Guardar imagen/);
  assert.match(DRAWER, /setProductCoverAction/);
  assert.match(DRAWER, /signProductCoverUploadAction/);
  assert.match(DRAWER, /importProductCoverFromUrlAction/);
  assert.match(DRAWER, /cloudName/);
  assert.match(DRAWER, /CLOUDINARY_IMAGE_MAX_BYTES/);

  // S1: imágenes de proveedor visibles (cuadradas) con selector de portada; sin subida propia en ese caso.
  assert.match(DRAWER, /listProductProviderImagesAction/);
  assert.match(DRAWER, /selectProductProviderImageAction/);
  assert.match(DRAWER, /providerImageCoverLabel/);
  assert.match(DRAWER, /hasProviderImages \?/);
  assert.match(DRAWER, /admin-provider-images-grid/);
  assert.match(DRAWER, /admin-provider-image-preview/);
  assert.match(DRAWER, /Imágenes del proveedor/);
  assert.match(DRAWER, /selectProviderCover\(image\.id\)/);
  assert.match(DRAWER, /isEffectiveCover/);
  assert.match(DRAWER, /providerCoverNotice/);
  assert.match(DRAWER, /providerCoverError/);
});

test("S1: filtro local de categorías ignora mayúsculas y diacríticos y busca por substring", () => {
  const options = [
    { id: "1", name: "Juegos" },
    { id: "2", name: "Suscripciones" },
    { id: "3", name: "Música y audio" },
    { id: "4", name: "Educación" },
  ];
  assert.equal(normalizeCategorySearch("  Música  "), "musica");
  assert.deepEqual(filterCategoryOptions(options, "").map((option) => option.id), ["1", "2", "3", "4"]);
  assert.deepEqual(filterCategoryOptions(options, "JUEG").map((option) => option.id), ["1"]);
  assert.deepEqual(filterCategoryOptions(options, "musica").map((option) => option.id), ["3"]);
  assert.deepEqual(filterCategoryOptions(options, "cacion").map((option) => option.id), ["4"]);
  assert.deepEqual(filterCategoryOptions(options, "inexistente"), []);
});

test("S3: requisitos e instrucciones usan título editable + HtmlEditor con límite y legacy a HTML", () => {
  assert.match(DRAWER, /requirementsTitle: string/);
  assert.match(DRAWER, /requirementsHtml: string/);
  assert.match(DRAWER, /instructionsTitle: string/);
  assert.match(DRAWER, /instructionsHtml: string/);

  assert.match(DRAWER, /Título de requisitos/);
  assert.match(DRAWER, /Título de instrucciones/);
  assert.match(DRAWER, /placeholder="Términos y condiciones"/);
  assert.match(DRAWER, /placeholder="Cómo funciona \/ Cómo canjear"/);
  assert.match(DRAWER, /maxLength=\{120\}/);
  assert.match(DRAWER, /requirementsTitle: row\.requirementsTitle \?\? ""/);
  assert.match(DRAWER, /instructionsTitle: row\.instructionsTitle \?\? ""/);
  assert.match(DRAWER, /requirementsHtml: row\.requirementsHtml \?\? \(row\.requirements \? legacyTextToHtml\(row\.requirements\) : ""\)/);
  assert.match(DRAWER, /instructionsHtml: row\.instructionsHtml \?\? \(row\.instructions \? legacyTextToHtml\(row\.instructions\) : ""\)/);

  assert.equal((DRAWER.match(/<HtmlEditor/g) ?? []).length, 3);
  assert.match(DRAWER, /label="Descripción"/);
  assert.match(DRAWER, /label="Requisitos"/);
  assert.match(DRAWER, /label="Instrucciones"/);
  assert.match(DRAWER, /PRODUCT_DESCRIPTION_HTML_MAX_BYTES/);
  assert.doesNotMatch(DRAWER, /requirements: text\(draft\.requirements\)/);
  assert.doesNotMatch(DRAWER, /instructions: text\(draft\.instructions\)/);
  assert.match(DRAWER, /Los requisitos actuales son texto simple; al guardar se mostrarán con el formato del editor/);
  assert.match(DRAWER, /Las instrucciones actuales son texto simple; al guardar se mostrarán con el formato del editor/);
  assert.doesNotMatch(DRAWER, /HTML sanitizado/);
  assert.doesNotMatch(DRAWER, /dangerouslySetInnerHTML/);
  assert.doesNotMatch(DRAWER, /import "server-only"/);
});

test("S2: tipo de entrega manual bloqueado en edición y producto nace sin variantes", () => {
  assert.match(DRAWER, /Tipo de entrega manual/);
  assert.match(DRAWER, /Cuentas \(correo y contraseña\)/);
  assert.match(DRAWER, /Códigos o licencias/);
  assert.match(DRAWER, /Recargas manuales/);
  assert.match(DRAWER, /Elegí el tipo de entrega manual/);
  assert.match(DRAWER, /Sin clasificar \(legado\)/);
  assert.match(DRAWER, /required=\{currentRow === null\}/);
  assert.match(DRAWER, /disabled=\{pending \|\| currentRow !== null\}/);
  assert.match(DRAWER, /No se puede cambiar después de crear el producto\./);
  assert.match(DRAWER, /if \(key === "manualFulfillmentType"\) continue;/);
  assert.match(DRAWER, /setTab\("variants"\)/);
  assert.doesNotMatch(DRAWER, /Producto de proveedor o legado/);
  assert.doesNotMatch(DRAWER, /Entrega digital/);
});

test("S2: variantes nuevas nacen deshabilitadas y el alta inicia vacía", () => {
  const draft = emptyVariantDraft();
  assert.equal(draft.isEnabled, false);
  assert.equal(draft.name, "");
  assert.equal("costAmount" in draft, false);
  assert.equal(draft.stockQuantity, "");
  assert.doesNotMatch(JSON.stringify(draft), /fulfillmentType|inputSchema/);

  assert.equal(buildVariantPayload(draft).ok, false, "S2: la base es obligatoria");
  draft.pricing.baseUsd = "10";
  const built = buildVariantPayload(draft);
  assert.equal(built.ok, true);
  if (!built.ok) return;
  assert.equal(built.payload.isEnabled, false);
  assert.equal("costAmount" in built.payload, false);
  assert.equal("costCurrency" in built.payload, false);
  assert.equal("slots" in built.payload, false);
  assert.equal("stockQuantity" in built.payload, false);
  assert.equal("fulfillmentType" in built.payload, false);
  assert.equal("inputSchema" in built.payload, false);

  assert.match(VARIANTS, /Nace deshabilitada/);
  assert.match(VARIANTS, /Sin variantes todavía/);
  assert.match(VARIANTS, /Nueva variante/);
});

test("S2: acciones de variante Editar/Habilitar/Deshabilitar/Eliminar/Importar y sin Subir/Bajar", () => {
  assert.match(VARIANTS, /deleteVariantAction/);
  assert.match(VARIANTS, /AlertModal/);
  assert.match(VARIANTS, /Eliminar/);
  assert.match(VARIANTS, /Habilitar/);
  assert.match(VARIANTS, /Deshabilitar/);
  assert.match(VARIANTS, /Importar stock/);
  assert.match(VARIANTS, /Editar/);
  assert.doesNotMatch(VARIANTS, />\s*Subir\s*</);
  assert.doesNotMatch(VARIANTS, />\s*Bajar\s*</);
  assert.doesNotMatch(VARIANTS, /\bSubir\b|\bBajar\b/);
  assert.doesNotMatch(DRAWER, />\s*(Subir|Bajar)\s*</);
});

test("S3: orden por arrastre HTML5 + teclado persistido con reorderVariantsAction", () => {
  assert.match(VARIANTS, /draggable/);
  assert.match(VARIANTS, /onDragStart/);
  assert.match(VARIANTS, /onDragOver/);
  assert.match(VARIANTS, /onDrop/);
  assert.match(VARIANTS, /onDragEnd/);
  assert.match(VARIANTS, /reorderVariantsAction/);
  assert.match(VARIANTS, /variantIds: reordered\.map\(\(variant\) => variant\.id\)/);
  assert.match(VARIANTS, /ArrowUp/);
  assert.match(VARIANTS, /ArrowDown/);
  assert.match(VARIANTS, /Presioná y mové para cambiar el orden/);
  assert.doesNotMatch(VARIANTS, /moveVariant/);
  assert.doesNotMatch(VARIANTS, /updateVariantAction\(\{ id: variant\.id, position/);
});

test("S3: formulario de variante limpio (un solo Costo base USD, precio en vivo, sin campos del comprador)", () => {
  assert.match(PRICING, /Costo base \(USD\)/);
  for (const source of [VARIANTS, DRAWER, PRICING]) {
    assert.doesNotMatch(source, /Costo \(USD\)|Precio base|precio base|Tipo de base/);
  }
  assert.match(VARIANTS, /<AdminPricingFields/);
  assert.match(PRICING, /previewFinalPrice/);
  assert.match(PRICING, /formatPreviewMoney/);
  assert.match(PRICING, /Falta tasa USD→BOB/);
  assert.match(PRICING, /Margen inválido/);
  assert.match(PRICING, /Precios por audiencia/);
  assert.doesNotMatch(VARIANTS, />Posición</);
  assert.doesNotMatch(VARIANTS, /Moneda del costo/);
  assert.doesNotMatch(VARIANTS, /label=\{label\}[\s\S]{0,80}<select[\s\S]{0,80}Entrega/);
  assert.doesNotMatch(VARIANTS, /AdminVariantInputFields/);
  assert.doesNotMatch(VARIANTS, /inputSchema/);
  assert.doesNotMatch(VARIANTS, /Campos que debe completar el comprador/);
  assert.match(VARIANTS, /manualFulfillmentType=\{manualFulfillmentType\}/);
  // Importación y unidades dependen solo de que la variante sea own_stock.
  assert.doesNotMatch(VARIANTS, /!isSingleAutomatic && variant\.fulfillmentType === "own_stock"/);
  assert.match(VARIANTS, /\{variant\.fulfillmentType === "own_stock" \? \(/);
  assert.match(VARIANTS, /isSingleAutomatic/);
});

test("S3 helper previewDerivedPrice: USD half-up, vista Bs half-up con tasa vigente, faltantes y formato", () => {
  assert.deepEqual(
    previewDerivedPrice({ costUsd: "10", marginPct: "20", currency: "USD" }),
    { ok: true, amount: "12.00" },
  );
  assert.deepEqual(
    previewDerivedPrice({ costUsd: "0.01", marginPct: "50", currency: "USD" }),
    { ok: true, amount: "0.02" },
  );
  assert.deepEqual(
    previewDerivedPrice({ costUsd: "10", marginPct: "10", currency: "BOB", usdToBobRate: "6.96", roundingStep: "0.5" }),
    { ok: true, amount: "76.56" },
  );
  assert.deepEqual(
    previewDerivedPrice({ costUsd: "10", marginPct: "0", currency: "BOB", usdToBobRate: "6.96", roundingStep: "1" }),
    { ok: true, amount: "69.60" },
  );
  assert.deepEqual(
    previewDerivedPrice({ costUsd: "", marginPct: "10", currency: "USD" }),
    { ok: false, reason: "missing_cost" },
  );
  assert.deepEqual(
    previewDerivedPrice({ costUsd: "10", marginPct: "", currency: "USD" }),
    { ok: false, reason: "invalid_margin" },
  );
  assert.deepEqual(
    previewDerivedPrice({ costUsd: "10", marginPct: "10", currency: "BOB", usdToBobRate: null }),
    { ok: false, reason: "missing_rate" },
  );
  assert.equal(formatPreviewMoney("12.00", "USD"), "US$ 12.00");
  assert.equal(formatPreviewMoney("77.00", "BOB"), "Bs 77.00");
});

test("S2/S3: payload de variante admin con costo base USD, recargos y stock numérico", () => {
  const draft = emptyVariantDraft();
  draft.name = "  Recarga 100 WC  ";
  draft.isEnabled = true;
  draft.stockQuantity = " 3 ";
  draft.pricing.baseUsd = " 15.00 ";
  draft.pricing.markups.boliviaClient = " 25 ";
  const built = buildVariantPayload(draft, { withStockQuantity: true });
  assert.equal(built.ok, true);
  if (!built.ok) return;
  assert.equal(built.payload.name, "Recarga 100 WC");
  assert.equal(built.payload.isEnabled, true);
  assert.equal(built.payload.stockQuantity, 3);
  assert.deepEqual(built.payload.pricing, { baseUsd: "15.00", markups: { boliviaClient: "25", boliviaReseller: "", foreignClient: "", foreignReseller: "" } });

  const noStock = buildVariantPayload({ ...draft, stockQuantity: "" }, { withStockQuantity: true });
  assert.equal(noStock.ok, true);
  if (noStock.ok) assert.equal(noStock.payload.stockQuantity, null);

  const ownStock = buildVariantPayload(draft);
  assert.equal(ownStock.ok, true);
  if (ownStock.ok) assert.equal("stockQuantity" in ownStock.payload, false);

  const badCost = buildVariantPayload({ ...draft, pricing: { ...draft.pricing, baseUsd: "-1" } });
  assert.equal(badCost.ok, false);
  const badStock = buildVariantPayload({ ...draft, stockQuantity: "-1" }, { withStockQuantity: true });
  assert.equal(badStock.ok, false);
});

test("S4: campos del comprador a nivel producto según buyerFieldsMode", () => {
  assert.match(DRAWER, /AdminVariantInputFields/);
  assert.match(DRAWER, /buyerFieldsMode === "manual_topup" \|\| row\.buyerFieldsMode === "provider"/);
  assert.match(DRAWER, /allowNumber=\{allowNumberFields\}/);
  assert.match(DRAWER, /Se piden una vez por producto: todas las variantes los heredan/);
  assert.match(DRAWER, /inputSchema: inputSchemaDraftFromFields\(row\.inputSchema\)/);
  assert.match(DRAWER, /data-testid="admin-product-buyer-fields"/);
  assert.match(DRAWER, /inputSchemaClientError/);
  assert.match(OPS, /buyerFieldsMode/);
  assert.match(OPS, /"manual_topup" \| "provider" \| "none"/);

  const invalid = [{ key: "Bad Key", label: "ID", required: true, type: "text" as const, placeholder: "" }];
  assert.match(inputSchemaClientError(invalid) ?? "", /minúsculas/);
});

test("S1-S2: alta manual en dos pasos visibles con botón principal explícito", () => {
  assert.match(DRAWER, /Paso 1 de 2 · Datos del producto/);
  assert.match(DRAWER, /Guardar y continuar al paso 2/);
  assert.match(DRAWER, /Paso 2 de 2 · Stock y variantes/);
  assert.match(DRAWER, /mode === "page"/);
});

test("S5: modal de importación sin archivo ni select de entrega; cuentas por unidad y códigos", () => {
  assert.match(IMPORT_MODAL, /Importar unidades/);
  assert.match(IMPORT_MODAL, /manualFulfillmentType/);
  assert.match(IMPORT_MODAL, /serializeAccountPoolRows/);
  assert.match(IMPORT_MODAL, /duplicateAccountRow/);
  assert.match(IMPORT_MODAL, /Agregar cuenta/);
  assert.match(IMPORT_MODAL, /Duplicar fila/);
  assert.match(IMPORT_MODAL, /Quitar/);
  assert.match(IMPORT_MODAL, /Correo/);
  assert.match(IMPORT_MODAL, /Contraseña/);
  assert.match(IMPORT_MODAL, /Un código por línea/);
  assert.match(IMPORT_MODAL, /countCodePoolLines/);
  assert.match(IMPORT_MODAL, /variants\.length > 1/);
  assert.doesNotMatch(IMPORT_MODAL, /type="file"/);
  assert.doesNotMatch(IMPORT_MODAL, /\bARCHIVO\b/);
  assert.doesNotMatch(IMPORT_MODAL, /\.txt/);
  assert.doesNotMatch(IMPORT_MODAL, /\.csv/);
  assert.doesNotMatch(IMPORT_MODAL, /filename/);
  assert.doesNotMatch(IMPORT_MODAL, /<select[\s\S]{0,160}(Entrega|Stock propio|Entrega manual)/);
  assert.doesNotMatch(IMPORT_MODAL, /Agregar unidad/);
  assert.match(INVENTORY, /Inventario de unidades/);
  assert.match(INVENTORY, /Importar unidades/);
  assert.match(INVENTORY, /unidades guardadas/);
  assert.match(INVENTORY, /variants=\{variantOptions\}/);
});

test("S5: filas de cuentas por unidad, duplicar, validación y serialización CSV", () => {
  const rows = [
    { correo: "  a@example.test ", contrasena: " clave " },
    { correo: "", contrasena: "" },
  ];
  assert.equal(accountPoolReadyCount(rows), 1);
  assert.equal(accountPoolHasPartialRow(rows), false);
  const serialized = serializeAccountPoolRows(rows);
  assert.equal(serialized.ok, true);
  if (!serialized.ok) return;
  assert.equal(serialized.units, 1);
  assert.equal(serialized.text, "Correo,Contraseña\na@example.test,clave");

  const partial = [{ correo: "solo@example.test", contrasena: "  " }];
  assert.equal(accountPoolHasPartialRow(partial), true);
  assert.equal(serializeAccountPoolRows(partial).ok, false);
});

test("S8: filas de cuentas entrecomillan campos CSV con coma, comilla, CR o LF (RFC 4180)", () => {
  const special = serializeAccountPoolRows([
    { correo: "a,b@example.test", contrasena: 'pa"ss,word' },
    { correo: "multi\nline@example.test", contrasena: "carriage\rreturn" },
  ]);
  assert.equal(special.ok, true);
  if (!special.ok) return;
  assert.equal(special.units, 2);
  assert.equal(
    special.text,
    'Correo,Contraseña\n"a,b@example.test","pa""ss,word"\n"multi\nline@example.test","carriage\rreturn"',
  );

  const plain = serializeAccountPoolRows([{ correo: "a@example.test", contrasena: "clave" }]);
  assert.equal(plain.ok, true);
  if (!plain.ok) return;
  assert.equal(plain.text, "Correo,Contraseña\na@example.test,clave");
});

test("S5: code_pool cuenta líneas no vacías sin archivos", () => {
  assert.equal(countCodePoolLines("123\n\n 456 \r\n"), 2);
  assert.match(IMPORT_MODAL, /Un código por línea/);
  assert.match(IMPORT_MODAL, /countCodePoolLines/);
});

test("S10/S1: portada de proveedor conserva etiquetas de estado y el drawer las usa", () => {
  assert.equal(providerImageCoverLabel({ isCover: true, isEffectiveCover: false }), "Portada actual");
  assert.equal(providerImageCoverLabel({ isCover: false, isEffectiveCover: true }), "Portada por defecto");
  assert.equal(providerImageCoverLabel({ isCover: false, isEffectiveCover: false }), "Usar como portada");
  assert.match(DRAWER, /providerImageCoverLabel/);
});
