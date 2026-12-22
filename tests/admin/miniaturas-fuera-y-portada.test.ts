/**
 * Miniaturas fuera del admin (S1/S2) y preview de portada horizontal (S3):
 * la tabla de categorías sin columna Imagen, el editor de producto sin
 * miniaturas de categoría y la preview de portada en 16:9.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const ROOT = new URL("../../", import.meta.url);
const read = (path: string): string => readFileSync(new URL(path, ROOT), "utf8");

const CATEGORIES = read("src/features/admin/components/admin-categories-view.tsx");
const DRAWER = read("src/features/admin/components/admin-product-drawer.tsx");

/** Solo la tabla del listado: del caption al cierre, excluye el editor (que sí edita la imagen). */
const tableStart = CATEGORIES.indexOf("Categorías del catálogo");
const tableEnd = CATEGORIES.indexOf("</table>", tableStart);
const CATEGORIES_TABLE = tableStart >= 0 && tableEnd > tableStart ? CATEGORIES.slice(tableStart, tableEnd) : "";

test("S1: la tabla de categorías no tiene columna Imagen ni miniaturas", () => {
  assert.ok(CATEGORIES_TABLE.length > 0, "existe la tabla de categorías con caption");
  assert.doesNotMatch(CATEGORIES_TABLE, />Imagen</);
  assert.doesNotMatch(CATEGORIES_TABLE, /h-10 w-10 rounded-lg bg-bg object-cover/);
  assert.doesNotMatch(CATEGORIES_TABLE, /category\.imageUrl/);
});

test("S2: el editor de producto no muestra miniaturas de categoría", () => {
  assert.doesNotMatch(DRAWER, /h-6 w-6 shrink-0 rounded-full bg-bg object-cover/);
  assert.doesNotMatch(DRAWER, /h-10 w-10 shrink-0 rounded-md bg-bg object-cover/);
  assert.doesNotMatch(DRAWER, /Sin img\./);
});

test("S3: la preview de portada del editor es horizontal", () => {
  assert.match(DRAWER, /admin-product-cover-preview[\s\S]{0,200}aspect-video/);
  assert.doesNotMatch(DRAWER, /aspect-\[4\/5\]/);
  assert.match(DRAWER, /width=\{256\}[\s\S]{0,120}height=\{144\}/);
  assert.match(DRAWER, /max-w-64/);
  assert.match(DRAWER, /lg:grid-cols-\[minmax\(0,1fr\)_16rem\]/);
});
