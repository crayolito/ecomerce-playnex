/**
 * S1/S2/S3 — contrato de UI del detalle del proveedor: pestañas nuevas
 * (productos comprados y fallos propios), enlace directo al pedido, y bloque
 * de importación comprensible en el catálogo.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (path: string): string => readFileSync(path, "utf8");

const DETAIL = read("src/features/vemper/components/provider-detail-view.tsx");
const PURCHASES = read("src/features/vemper/components/provider-purchases-panel.tsx");
const FAILURES = read("src/features/vemper/components/provider-failures-panel.tsx");
const HISTORY = read("src/features/vemper/components/provider-history-panel.tsx");
const CATALOG = read("src/features/vemper/components/provider-catalog-panel.tsx");

test("S3: pestaña Productos comprados muestra totales, resumen por producto y fallos con enlace al pedido", () => {
  assert.match(DETAIL, /id: "pedidos", label: "Productos comprados"/);
  assert.match(DETAIL, /<ProviderPurchasesPanel view=\{view\} \/>/);
  assert.match(PURCHASES, /Productos comprados a \{account\.displayName\}/);
  assert.match(PURCHASES, /Unidades compradas/);
  assert.match(PURCHASES, /Ingreso total/);
  assert.match(PURCHASES, /Costo proveedor/);
  assert.match(PURCHASES, /Ganancia neta/);
  assert.match(PURCHASES, /Cantidad comprada/);
  assert.match(PURCHASES, /Detalle de pedidos y fallos/);
  assert.match(PURCHASES, /row\.lastError/);
  assert.match(PURCHASES, /\/admin\/pedidos\?orderId=/);
  assert.match(PURCHASES, /if \(amount === null\) return "—"/);
  assert.match(PURCHASES, /Siguiente/);
  assert.match(PURCHASES, /Anterior/);
});

test("S1: fallos del proveedor separa producto y sincronización, y el historial enlaza a su propia pestaña", () => {
  assert.match(DETAIL, /id: "fallos", label: "Fallos"/);
  assert.match(DETAIL, /<ProviderFailuresPanel/);
  assert.match(DETAIL, /syncFailures=\{view\.syncFailures\}/);
  assert.match(FAILURES, /Fallos de producto de \{providerName\}/);
  assert.match(FAILURES, /Fallos de sincronización de \{providerName\}/);
  assert.match(FAILURES, /Sin fallos de producto pendientes para este proveedor/);
  assert.match(FAILURES, /Sin fallos de sincronización para este proveedor/);
  assert.match(FAILURES, /\/admin\/pedidos\?orderId=/);
  assert.match(HISTORY, /tab=fallos/);
  assert.doesNotMatch(HISTORY, /href="\/admin\/proveedores\/fallos"/);
});

test("S2: el importador explica la categoría local y el resultado de importar", () => {
  assert.match(CATALOG, /Importar ítems seleccionados a productos de tu tienda/);
  assert.match(CATALOG, /Categoría local para lo importado/);
  assert.match(CATALOG, /elegí a qué categoría de <strong>tu tienda<\/strong> van a/);
  assert.match(CATALOG, /productos locales nuevos y ocultos/);
  assert.match(CATALOG, /ítems inválidos se omiten con su motivo/);
  assert.match(CATALOG, /Todavía no marcaste ningún ítem en la tabla/);
  assert.match(CATALOG, /Quitar selección/);
  assert.match(CATALOG, /Ver detalle/);
  assert.match(CATALOG, /aria-label=\{`Ver detalle de /);
  assert.match(CATALOG, /data-testid="provider-catalog-import"/);
});
