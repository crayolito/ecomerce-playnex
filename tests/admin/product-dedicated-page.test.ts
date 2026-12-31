/**
 * S8/S10 — producto en página dedicada, enlaces desde el listado, slots de precio
 * rotulados por mercado/audiencia y reordenamiento de variantes.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { PRICING_FIELDS, providerImageCoverLabel } from "../../src/features/admin/lib/admin-product-draft.ts";

const LIST_PAGE = "src/app/(admin)/admin/productos/page.tsx";
const NEW_PAGE = "src/app/(admin)/admin/productos/nuevo/page.tsx";
const EDIT_PAGE = "src/app/(admin)/admin/productos/[id]/page.tsx";
const VIEW = readFileSync("src/features/admin/components/admin-products-view.tsx", "utf8");
const TABLE = readFileSync("src/features/admin/components/admin-product-table.tsx", "utf8");
const EDITOR = readFileSync("src/features/admin/components/admin-product-drawer.tsx", "utf8");
const EDITOR_VIEW = readFileSync("src/features/admin/components/admin-product-editor-view.tsx", "utf8");
const VARIANTS = readFileSync("src/features/admin/components/admin-product-variants.tsx", "utf8");
const PRICING = readFileSync("src/features/admin/components/admin-pricing-fields.tsx", "utf8");
const LINK_PANEL = readFileSync("src/features/vemper/components/provider-link-panel.tsx", "utf8");
const PROVIDER_LINK = readFileSync("src/features/vemper/data/provider-link.ts", "utf8");

test("S8: existen rutas dedicadas para nuevo producto y edición por id, con authz de servidor", () => {
  assert.equal(existsSync(NEW_PAGE), true);
  assert.equal(existsSync(EDIT_PAGE), true);
  const nuevo = readFileSync(NEW_PAGE, "utf8");
  const editar = readFileSync(EDIT_PAGE, "utf8");

  for (const source of [nuevo, editar]) {
    assert.match(source, /getSession\(\)/);
    assert.match(source, /if \(!session\) redirect\("\/login"\)/);
    assert.match(source, /if \(session\.role !== "admin"\) redirect\("\/"\)/);
    assert.match(source, /AdminProductEditorView/);
    assert.match(source, /export const dynamic = "force-dynamic"/);
    assert.doesNotMatch(source, /AdminProductDrawer/);
  }
  assert.match(nuevo, /<AdminProductEditorView[\s\S]*row=\{null\}/);
  assert.match(editar, /getProductAction\(\{ id \}\)/);
  assert.match(editar, /notFound\(\)/);
  assert.match(editar, /row=\{product\.data\}/);
});

test("S8: la página dedicada usa el editor en modo page con pestañas Producto y Variantes", () => {
  assert.match(EDITOR_VIEW, /AdminProductEditor[\s\S]*mode="page"/);
  assert.match(EDITOR, /mode\?: "drawer" \| "page"/);
  assert.match(EDITOR, /role="tab"/);
  assert.match(EDITOR, />\s*Producto\s*</);
  assert.match(EDITOR, />\s*Variantes\s*</);
  assert.match(EDITOR, /AdminProductVariants/);
  assert.match(EDITOR, /AdminUnsavedChangesGuard/);
  assert.match(EDITOR, /AdminCategoryCombobox/);
  assert.match(EDITOR, /mode === "page"[\s\S]*data-testid="admin-product-editor"/);
  assert.match(EDITOR, /router\.replace\(`\/admin\/productos\/\$\{created\.id\}\?tab=variants\$\{volver\}`\)/);
  assert.match(EDITOR, /encodeURIComponent\(returnTo\)/);
});

test("S8: el listado enlaza a las páginas dedicadas y preserva filtros/búsqueda/paginación", () => {
  assert.doesNotMatch(VIEW, /AdminProductDrawer|setDrawer/);
  assert.match(VIEW, /href=\{dedicatedHref\("\/admin\/productos\/nuevo"\)\}/);
  assert.match(VIEW, /editHref=\{\(row\) => dedicatedHref\(`\/admin\/productos\/\$\{row\.id\}`\)\}/);
  assert.match(VIEW, /volver=/);
  assert.match(VIEW, /encodeURIComponent\(`\/admin\/productos\?\$\{currentQuery\}`\)/);
  assert.match(TABLE, /import Link from "next\/link"/);
  assert.match(TABLE, /<Link href=\{editHref\(row\)\}/);
  assert.doesNotMatch(TABLE, /onEdit\(row\)/);
  const listPage = readFileSync(LIST_PAGE, "utf8");
  assert.match(listPage, /filters=\{\{ q, status, category, provider, stock, variants \}\}/);
});

test("S10: los precios se rotulan por región y audiencia (BOB es vista calculada)", () => {
  const labels = PRICING_FIELDS.map((field) => field.label);
  assert.deepEqual(labels, ["Bolivia — Cliente", "Bolivia — Revendedor", "Extranjero — Cliente", "Extranjero — Revendedor"]);
  assert.match(VARIANTS, /PRICING_FIELDS/);
  assert.match(VARIANTS, /<AdminPricingFields/);
  assert.match(LINK_PANEL, /MARKUP_LABELS/);
  assert.match(PRICING, /Precios por audiencia/);
});

test("S3: variantes reordenables por arrastre desde admin persisten con reorderVariantsAction", () => {
  assert.doesNotMatch(VARIANTS, /const moveVariant = \(index: number, delta: number\)/);
  assert.doesNotMatch(VARIANTS, />\s*Subir\s*</);
  assert.doesNotMatch(VARIANTS, />\s*Bajar\s*</);
  assert.match(VARIANTS, /draggable/);
  assert.match(VARIANTS, /onDragStart/);
  assert.match(VARIANTS, /onDragOver/);
  assert.match(VARIANTS, /onDrop/);
  assert.match(VARIANTS, /onDragEnd/);
  assert.match(VARIANTS, /reorderVariantsAction/);
  assert.match(VARIANTS, /ArrowUp/);
  assert.match(VARIANTS, /ArrowDown/);
});

test("S4: enlazar proveedor conserva input_schema y los campos del comprador están a nivel producto", () => {
  assert.doesNotMatch(PROVIDER_LINK, /input_schema\s*=\s*'\[\]'::jsonb/);
  const FIELDS = readFileSync("src/features/admin/components/admin-variant-input-fields.tsx", "utf8");
  assert.match(EDITOR, /AdminVariantInputFields/);
  assert.match(EDITOR, /buyerFieldsMode/);
  assert.match(EDITOR, /Campos del comprador/);
  assert.match(FIELDS, /Campos que debe completar el comprador/);
  assert.match(FIELDS, /Obligatorio/);
  assert.match(FIELDS, /Placeholder \(opcional\)/);
  assert.doesNotMatch(VARIANTS, /AdminVariantInputFields/);
  assert.doesNotMatch(VARIANTS, /inputSchema/);
});

test("S1: las imágenes del proveedor se muestran cuadradas y la portada se elige desde el producto", () => {
  assert.match(EDITOR, /listProductProviderImagesAction/);
  assert.match(EDITOR, /selectProductProviderImageAction/);
  assert.match(EDITOR, /providerImageCoverLabel/);
  assert.match(EDITOR, /data-testid="admin-provider-images-grid"/);
  assert.match(EDITOR, /data-testid="admin-provider-image-preview"/);
  assert.match(EDITOR, /Imágenes del proveedor/);
  assert.match(EDITOR, /aspect-square/);
  assert.doesNotMatch(EDITOR, /Sincronizadas automáticamente/);
});

test("S5: modal de importación documenta códigos en lote y cuentas por fila sin archivos", () => {
  const MODAL = readFileSync("src/features/admin/components/admin-import-modal.tsx", "utf8");
  assert.match(MODAL, /separadas? por coma/);
  assert.match(MODAL, /descartan vacíos y duplicados/);
  assert.match(MODAL, /Agregar cuenta/);
  assert.match(MODAL, /Duplicar fila/);
  assert.doesNotMatch(MODAL, /type="file"/);
  assert.doesNotMatch(MODAL, /\.txt|\.csv/);
});

test("S6/S1: imágenes de proveedor distinguen portada explícita y portada efectiva por defecto", () => {
  assert.equal(providerImageCoverLabel({ isCover: true, isEffectiveCover: false }), "Portada actual");
  assert.equal(providerImageCoverLabel({ isCover: false, isEffectiveCover: true }), "Portada por defecto");
  assert.equal(providerImageCoverLabel({ isCover: false, isEffectiveCover: false }), "Usar como portada");
  assert.equal(providerImageCoverLabel({ isCover: true, isEffectiveCover: true }), "Portada actual");

  assert.match(EDITOR, /providerImageCoverLabel/);
  assert.match(EDITOR, /isEffectiveCover/);
  const OPS = readFileSync("src/features/admin/data/catalog-admin-ops.ts", "utf8");
  assert.match(OPS, /isEffectiveCover: boolean/);
  assert.match(OPS, /FROM product_images[\s\S]*is_cover/);
  assert.match(OPS, /isEffectiveCover: image\.id === effectiveCoverId/);
});
