/**
 * productos-admin-ventana-stock — guard de cierre, stock_quantity y sidebar.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { variantCreateSchema, variantUpdateSchema } from "../../src/features/admin/data/catalog-schemas.ts";

const DRAWER = readFileSync("src/features/admin/components/admin-drawer.tsx", "utf8");
const PRODUCT_DRAWER = readFileSync("src/features/admin/components/admin-product-drawer.tsx", "utf8");
const VARIANTS = readFileSync("src/features/admin/components/admin-product-variants.tsx", "utf8");
const TABLE = readFileSync("src/features/admin/components/admin-product-table.tsx", "utf8");
const SIDEBAR = readFileSync("src/features/admin/components/admin-sidebar.tsx", "utf8");
const MIGRATION = readFileSync("db/migrations/0037_variante_stock_numerico.sql", "utf8");

test("AdminDrawer expone beforeClose y lo usa en X/Esc/overlay", () => {
  assert.match(DRAWER, /beforeClose\?:/);
  assert.match(DRAWER, /requestClose/);
  assert.match(DRAWER, /await beforeClose/);
});

test("product drawer integra unsaved guard con beforeClose", () => {
  assert.match(PRODUCT_DRAWER, /useUnsavedChangesGuard/);
  assert.match(PRODUCT_DRAWER, /AdminUnsavedChangesGuard/);
  assert.match(PRODUCT_DRAWER, /beforeClose=\{beforeClose\}/);
  assert.match(PRODUCT_DRAWER, /persistPending/);
});

test("tabla de productos muestra columna Stock", () => {
  assert.match(TABLE, />Stock</);
  assert.match(TABLE, /stockAvailable/);
});

test("sidebar ya no lista Inventario de códigos; la ruta inventario sigue existiendo", () => {
  assert.doesNotMatch(SIDEBAR, /Inventario de códigos/);
  assert.doesNotMatch(SIDEBAR, /href: "\/admin\/inventario"/);
  const inventoryPage = readFileSync("src/app/(admin)/admin/inventario/page.tsx", "utf8");
  assert.match(inventoryPage, /AdminInventoryView|inventario/i);
});

test("variantes own_stock enlazan importar/ver unidades", () => {
  assert.match(VARIANTS, /Importar stock/);
  assert.match(VARIANTS, /Ver unidades/);
  assert.match(VARIANTS, /AdminStockUnitsModal/);
  assert.match(VARIANTS, /AdminImportModal/);
});

test("migración 0037: stock_quantity + vista manual_chat por cantidad", () => {
  assert.match(MIGRATION, /ADD COLUMN IF NOT EXISTS stock_quantity/);
  assert.match(MIGRATION, /product_variants_stock_quantity_check/);
  assert.match(MIGRATION, /DROP VIEW IF EXISTS v_variant_availability/);
  assert.match(MIGRATION, /WHEN 'manual_chat' THEN \(v\.stock_quantity IS NULL OR v\.stock_quantity > 0\)/);
});

test("schemas: stockQuantity solo en create manual_chat; update acepta entero ≥ 0 o null", () => {
  const okManual = variantCreateSchema.safeParse({ pricing: { baseUsd: "100" },
    productId: "11111111-1111-4111-8111-111111111111",
    name: "Manual",
    fulfillmentType: "manual_chat",
    stockQuantity: 3,
  });
  assert.equal(okManual.success, true);

  const rejectOwn = variantCreateSchema.safeParse({ pricing: { baseUsd: "100" },
    productId: "11111111-1111-4111-8111-111111111111",
    name: "Own",
    fulfillmentType: "own_stock",
    stockQuantity: 3,
  });
  assert.equal(rejectOwn.success, false);

  const updateOk = variantUpdateSchema.safeParse({
    id: "11111111-1111-4111-8111-111111111111",
    stockQuantity: null,
  });
  assert.equal(updateOk.success, true);

  const updateNeg = variantUpdateSchema.safeParse({
    id: "11111111-1111-4111-8111-111111111111",
    stockQuantity: -1,
  });
  assert.equal(updateNeg.success, false);
});
