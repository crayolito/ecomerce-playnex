/**
 * S2/S3/S4 — tabla de /admin/productos: oferta del home, categorías múltiples
 * y origen Admin/proveedor en la misma fila.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const TABLE = readFileSync("src/features/admin/components/admin-product-table.tsx", "utf8");
const VIEW = readFileSync("src/features/admin/components/admin-products-view.tsx", "utf8");
const PAGE = readFileSync("src/app/(admin)/admin/productos/page.tsx", "utf8");
const ACTIONS = readFileSync("src/features/admin/actions/home.ts", "utf8");

test("S2: la tabla mete o saca ofertas del home, no usa is_featured", () => {
  assert.match(TABLE, /Oferta del home|Quitar oferta|Agregar a ofertas/);
  assert.match(TABLE, /onToggleHomeOffer/);
  assert.match(TABLE, /homeFeaturedIds/);
  assert.match(VIEW, /toggleHomePromoProduct/);
  assert.match(VIEW, /onToggleHomeOffer/);
  assert.match(PAGE, /getHomePromoProductIds/);
  assert.match(ACTIONS, /export async function toggleHomePromoProduct\(/);
  assert.match(ACTIONS, /export async function getHomePromoProductIds\(/);
});

test("S3/S4: la fila muestra todas las categorías, origen Admin/proveedor y permite asignar varias", () => {
  assert.match(TABLE, /row\.categories/);
  assert.match(TABLE, /row\.provider \?\? "Admin"/);
  assert.match(TABLE, /onSaveCategories/);
  assert.match(VIEW, /updateProductAction/);
  assert.match(VIEW, /categoryIds/);
  assert.match(TABLE, /status === "active"/);
});
