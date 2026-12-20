/**
 * S1–S3 — drawer de producto: fuera Posición/Destacado, combobox de categorías
 * con búsqueda y altura limitada, y Rich Text Editor + título editable para
 * requisitos e instrucciones (con conversión legacy a HTML).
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
  providerImageCoverLabel,
  serializeAccountPoolRows,
} from "../../src/features/admin/lib/admin-product-draft.ts";

const DRAWER = readFileSync("src/features/admin/components/admin-product-drawer.tsx", "utf8");
const VARIANTS = readFileSync("src/features/admin/components/admin-product-variants.tsx", "utf8");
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

test("S2: combobox buscable de categorías con listbox scroll limitado y Sin categoría", () => {
  assert.match(COMBOBOX, /role="combobox"/);
  assert.match(COMBOBOX, /role="listbox"/);
  assert.match(COMBOBOX, /role="option"/);
  assert.match(COMBOBOX, /aria-expanded=\{open\}/);
  assert.match(COMBOBOX, /aria-controls=\{listboxId\}/);
  assert.match(COMBOBOX, /Sin categoría/);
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
  assert.doesNotMatch(DRAWER, /<select[\s\S]{0,300}Categoría/);
  assert.match(DRAWER, /categoryId: row\.categoryId \?\? ""/);
  assert.match(DRAWER, /categoryId: draft\.categoryId === "" \? null : draft\.categoryId/);

  assert.match(VIEW, /import type \{ AdminPage, CategoryOptionDTO, ProductRowDTO \}/);
  assert.match(VIEW, /categories: CategoryOptionDTO\[\]/);
  assert.doesNotMatch(VIEW, /AdminProductDrawer/);
  assert.match(FILTERS, /categories: CategoryOptionDTO\[\]/);
  assert.match(PAGE, /listCategoryOptionsAction/);
  assert.match(PAGE, /listCategoryOptionsAction\(\)/);
  assert.doesNotMatch(PAGE, /listCategoriesAction/);
  assert.match(PAGE, /categories=\{categories\.ok \? categories\.data : \[\]\}/);
});

test("S2: filtro local de categorías ignora mayúsculas y diacríticos y busca por substring", () => {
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

test("F8: el producto manual define el tipo y limita la carga a su variante interna", () => {
  assert.match(DRAWER, /Tipo de entrega manual/);
  assert.match(DRAWER, /Cuentas \(correo y contraseña\)/);
  assert.match(DRAWER, /Códigos o licencias/);
  assert.match(DRAWER, /Recargas manuales/);
  assert.match(DRAWER, /Elegí el tipo de entrega manual/);
  assert.match(DRAWER, /Sin clasificar \(legado\)/);
  assert.match(DRAWER, /required=\{currentRow === null\}/);
  assert.doesNotMatch(DRAWER, /Producto de proveedor o legado/);
  assert.match(VARIANTS, /manualFulfillmentType === null/);
  assert.match(VARIANTS, /Una cuenta por fila: Correo,Contraseña/);
  assert.match(VARIANTS, /Un código o licencia por fila/);
  assert.match(IMPORT_MODAL, /Importar unidades/);
  assert.match(IMPORT_MODAL, /Cuentas: pares Correo,Contraseña/);
  assert.match(IMPORT_MODAL, /Códigos\/licencias: uno por línea o/);
  assert.match(IMPORT_MODAL, /separados por coma/);
  assert.match(IMPORT_MODAL, /Un código por línea/);
  assert.match(IMPORT_MODAL, /Agregar unidad/);
  assert.match(IMPORT_MODAL, /Duplicar/);
  assert.match(IMPORT_MODAL, /Correo/);
  assert.match(IMPORT_MODAL, /Contraseña/);
  assert.match(INVENTORY, /Inventario de unidades/);
  assert.match(INVENTORY, /Importar unidades/);
  assert.match(INVENTORY, /unidades guardadas/);
});

test("S1-S2: alta manual en dos pasos visibles con botón principal explícito", () => {
  assert.match(DRAWER, /Paso 1 de 2 · Datos del producto/);
  assert.match(DRAWER, /Guardar y continuar al paso 2/);
  assert.match(DRAWER, /Paso 2 de 2 · Stock y variantes/);
  assert.match(DRAWER, /mode === "page"/);
});

test("S3: filas de cuentas por unidad, duplicar, validación y serialización CSV", () => {
  assert.match(IMPORT_MODAL, /manualFulfillmentType/);
  assert.match(IMPORT_MODAL, /serializeAccountPoolRows/);
  assert.match(IMPORT_MODAL, /duplicateAccountRow/);
  assert.match(IMPORT_MODAL, /Agregar unidad/);
  assert.match(IMPORT_MODAL, /Quitar/);
  assert.match(VARIANTS, /manualFulfillmentType=\{manualFulfillmentType\}/);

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

test("S4: code_pool cuenta líneas no vacías y conserva archivo .txt/.csv", () => {
  assert.equal(countCodePoolLines("123\n\n 456 \r\n"), 2);
  assert.match(IMPORT_MODAL, /Un código por línea/);
  assert.match(IMPORT_MODAL, /\.txt/);
  assert.match(IMPORT_MODAL, /countCodePoolLines/);
});

test("S5: campos del comprador solo en manual_topup/proveedor vemper y stock numérico", () => {
  assert.match(VARIANTS, /manualFulfillmentType === "manual_topup"/);
  assert.match(VARIANTS, /AdminVariantInputFields/);
  assert.match(VARIANTS, /readOnlyProviderSchema = isProviderEditing && !canEditInputSchema/);
  assert.doesNotMatch(VARIANTS, /Ilimitado/);
  assert.match(OPS, /current\.manual_fulfillment_type === "manual_topup"/);
  assert.doesNotMatch(
    OPS,
    /current\.manual_fulfillment_type === "manual_topup"[\s\S]{0,120}stockQuantity !== null/,
  );
  const draft = emptyVariantDraft();
  draft.fulfillmentType = "manual_chat";
  draft.stockQuantity = "3";
  const built = buildVariantPayload(draft);
  assert.equal(built.ok, true);
  if (!built.ok) return;
  assert.equal(built.payload.stockQuantity, 3);

  assert.equal(providerImageCoverLabel({ isCover: true, isEffectiveCover: false }), "Portada actual");
  assert.equal(providerImageCoverLabel({ isCover: false, isEffectiveCover: true }), "Portada por defecto");
  assert.equal(providerImageCoverLabel({ isCover: false, isEffectiveCover: false }), "Usar como portada");
});
