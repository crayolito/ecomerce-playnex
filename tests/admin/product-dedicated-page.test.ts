/**
 * S8/S10 — producto en página dedicada, enlaces desde el listado, slots de precio
 * rotulados por mercado/audiencia y reordenamiento de variantes.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { SLOT_KEYS, providerImageCoverLabel } from "../../src/features/admin/lib/admin-product-draft.ts";

const LIST_PAGE = "src/app/(admin)/admin/productos/page.tsx";
const NEW_PAGE = "src/app/(admin)/admin/productos/nuevo/page.tsx";
const EDIT_PAGE = "src/app/(admin)/admin/productos/[id]/page.tsx";
const VIEW = readFileSync("src/features/admin/components/admin-products-view.tsx", "utf8");
const TABLE = readFileSync("src/features/admin/components/admin-product-table.tsx", "utf8");
const EDITOR = readFileSync("src/features/admin/components/admin-product-drawer.tsx", "utf8");
const EDITOR_VIEW = readFileSync("src/features/admin/components/admin-product-editor-view.tsx", "utf8");
const VARIANTS = readFileSync("src/features/admin/components/admin-product-variants.tsx", "utf8");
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
  assert.match(EDITOR, /router\.replace\(`\/admin\/productos\/\$\{editableRow\.id\}\?tab=variants\$\{volver\}`\)/);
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
  assert.match(listPage, /filters=\{\{ q, status, category \}\}/);
});

test("S10: los 4 slots de precio se rotulan por mercado (BOB/USD) y audiencia", () => {
  const labels = SLOT_KEYS.map((slot) => slot.label);
  assert.deepEqual(labels, [
    "Bolivia (BOB) — Cliente",
    "Internacional (USD) — Cliente",
    "Bolivia (BOB) — Revendedor",
    "Internacional (USD) — Revendedor",
  ]);
  assert.match(VARIANTS, /SLOT_KEYS/);
  for (const label of labels) {
    assert.equal(LINK_PANEL.includes(label), true, label);
  }
  assert.match(VARIANTS, /Precios por audiencia/);
});

test("S10: variantes reordenables desde admin persisten posición", () => {
  assert.match(VARIANTS, /const moveVariant = \(index: number, delta: number\)/);
  assert.match(VARIANTS, />\s*Subir\s*</);
  assert.match(VARIANTS, />\s*Bajar\s*</);
  assert.match(VARIANTS, /updateVariantAction\(\{ id: variant\.id, position \}\)/);
});

test("S10: enlazar proveedor conserva input_schema y la UI muestra tipo/obligatoriedad", () => {
  assert.doesNotMatch(PROVIDER_LINK, /input_schema\s*=\s*'\[\]'::jsonb/);
  assert.match(VARIANTS, /inputFieldTypeLabel\(field\.type\)/);
  assert.match(VARIANTS, /obligatorio/);
  assert.match(VARIANTS, /opcional/);
  assert.match(VARIANTS, /Campos que completa el comprador/);
  assert.match(VARIANTS, /Se conservan al enlazar|se conservan al enlazar/);
});

test("S10: imágenes del proveedor se cargan automáticamente sin botón manual y priorizan portada", () => {
  assert.match(EDITOR, /useEffect\(\(\) => \{[\s\S]*?listProductProviderImagesAction\(\{ productId: currentProductId, page: 1 \}\)/);
  assert.doesNotMatch(EDITOR, /Cargar imágenes/);
  assert.match(EDITOR, /Sincronizadas automáticamente/);
  assert.match(EDITOR, /siempre tiene prioridad/);
});

test("S9: modal de importación documenta códigos en lote por coma y cuentas por par", () => {
  const MODAL = readFileSync("src/features/admin/components/admin-import-modal.tsx", "utf8");
  assert.match(MODAL, /separados por coma/);
  assert.match(MODAL, /descartan vacíos y duplicados/);
  assert.match(MODAL, /1 cuenta|pares Correo,Contraseña/);
});

test("S6: imágenes de proveedor distinguen portada explícita y portada efectiva por defecto", () => {
  assert.equal(providerImageCoverLabel({ isCover: true, isEffectiveCover: false }), "Portada actual");
  assert.equal(providerImageCoverLabel({ isCover: false, isEffectiveCover: true }), "Portada por defecto");
  assert.equal(providerImageCoverLabel({ isCover: false, isEffectiveCover: false }), "Usar como portada");
  assert.equal(providerImageCoverLabel({ isCover: true, isEffectiveCover: true }), "Portada actual");

  assert.match(EDITOR, /providerImageCoverLabel/);
  assert.match(EDITOR, /isEffectiveCover: false/);
  const OPS = readFileSync("src/features/admin/data/catalog-admin-ops.ts", "utf8");
  assert.match(OPS, /isEffectiveCover: boolean/);
  assert.match(OPS, /FROM product_images[\s\S]*is_cover/);
  assert.match(OPS, /isEffectiveCover: image\.id === effectiveCoverId/);
});
