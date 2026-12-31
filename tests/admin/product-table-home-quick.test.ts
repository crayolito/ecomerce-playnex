/**
 * S1/S2/S3 — tabla de /admin/productos: categoría y proveedor, oferta chica Sí/No,
 * estado clickeable y sin archivar ni asignación inline de categorías.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const TABLE = readFileSync("src/features/admin/components/admin-product-table.tsx", "utf8");
const VIEW = readFileSync("src/features/admin/components/admin-products-view.tsx", "utf8");
const PAGE = readFileSync("src/app/(admin)/admin/productos/page.tsx", "utf8");
const ACTIONS = readFileSync("src/features/admin/actions/home.ts", "utf8");
const PRODUCT_ACTIONS = readFileSync("src/features/admin/actions/product-actions.ts", "utf8");
const HOME = readFileSync("data/home-editable.ts", "utf8");

test("S2: la oferta del home es un botón chico Sí/No y usa el tope de 12", () => {
  assert.match(TABLE, /Categoría y proveedor/);
  assert.match(TABLE, /Oferta/);
  assert.match(TABLE, /onToggleHomeOffer/);
  assert.match(TABLE, /onHome \? "Sí" : "No"/);
  assert.match(TABLE, /homeFeaturedIds/);
  assert.match(VIEW, /toggleHomePromoProduct/);
  assert.match(VIEW, /onToggleHomeOffer/);
  assert.match(PAGE, /getHomePromoProductIds/);
  assert.match(ACTIONS, /export async function toggleHomePromoProduct\(/);
  assert.match(ACTIONS, /export async function getHomePromoProductIds\(/);
  assert.match(HOME, /maxPromoItems:\s*12/);
});

test("S1: sin asignación inline de categorías, sin Archivar ni deleteProductAction", () => {
  assert.match(TABLE, /row\.categories/);
  assert.match(TABLE, /row\.provider \?\? "Admin"/);
  assert.doesNotMatch(TABLE, /Asignar categorías/);
  assert.doesNotMatch(TABLE, /Guardar categorías/);
  assert.doesNotMatch(TABLE, /Archivar/);
  assert.doesNotMatch(TABLE, /Quitar oferta/);
  assert.doesNotMatch(TABLE, /Agregar a ofertas/);
  assert.doesNotMatch(TABLE, /onSaveCategories/);
  assert.doesNotMatch(VIEW, /onSaveCategories/);
  assert.doesNotMatch(VIEW, /deleteProductAction/);
  assert.doesNotMatch(VIEW, /Archivar/);
  assert.doesNotMatch(PRODUCT_ACTIONS, /deleteProductAction/);
});

test("S3: el estado Activo/Oculto es un botón clickeable", () => {
  assert.match(TABLE, /onToggleStatus/);
  assert.match(TABLE, /<button/);
  assert.match(TABLE, /aria-pressed/);
  assert.match(VIEW, /updateProductAction/);
  assert.match(VIEW, /status/);
});
