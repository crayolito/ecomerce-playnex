#!/usr/bin/env node
/**
 * Costo del scan de reconciliación de ZonaMovie (G, sin red).
 *
 * Modelo determinístico construido con las constantes REALES del repo:
 *   - `RECONCILE_MAX_PAGES` y `RECONCILE_PER_PAGE` (port + reconcile-window)
 *   - `DEFAULT_MIN_INTERVAL_MS` del cliente (throttle propio)
 *   - `RETRY_BATCH_LIMIT` (tamaño del lote del tick)
 * No hace HTTP ni toca proveedores: el build del worktree de auditoría no es
 * reproducible (node_modules symlinkeado, ver INFORME-2 §G), así que esto mide
 * el costo estructural del algoritmo, no la latencia del proveedor.
 *
 * Modelo vigente (S6): `retryPendingOrders` crea UN snapshot perezoso de
 * `GET /lines` por lote (TTL corto, sin estado global). Los intents comparten
 * las páginas ya pedidas y el peor caso del lote es `RECONCILE_MAX_PAGES`
 * listados + un detalle `GET /lines/{id}` por intent adoptado.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const ROOT = resolve(process.cwd());

function read(file) {
  return readFileSync(resolve(ROOT, file), "utf8");
}

function intFrom(file, regex, label) {
  const match = regex.exec(read(file));
  if (!match) throw new Error(`no se encontró ${label} en ${file}`);
  return Number(match[1]);
}

const MAX_PAGES = intFrom(
  "src/features/vemper/domain/reconcile-window.ts",
  /export const RECONCILE_MAX_PAGES\s*=\s*(\d+)/,
  "RECONCILE_MAX_PAGES",
);
const PER_PAGE = intFrom(
  "src/features/vemper/application/reconcile-line.ts",
  /export const RECONCILE_PER_PAGE\s*=\s*(\d+)/,
  "RECONCILE_PER_PAGE",
);
const THROTTLE_MS = intFrom(
  "src/features/vemper/adapters/zonamovie/http-zonamovie-client.ts",
  /export const DEFAULT_MIN_INTERVAL_MS\s*=\s*(\d+)/,
  "DEFAULT_MIN_INTERVAL_MS",
);
const BATCH = intFrom(
  "src/features/vemper/application/retry-pending-orders.ts",
  /export const RETRY_BATCH_LIMIT\s*=\s*(\d+)/,
  "RETRY_BATCH_LIMIT",
);

/** Páginas que consume un scan si la línea está en la posición `index` (0-based). */
function pagesFor(index) {
  if (index < 0) return MAX_PAGES; // ausente/truncado: recorre el tope
  return Math.min(MAX_PAGES, Math.floor(index / PER_PAGE) + 1);
}

const linesPerFullScan = MAX_PAGES * PER_PAGE;

console.log("Constantes reales del repo");
console.log(`  RECONCILE_MAX_PAGES   = ${MAX_PAGES}`);
console.log(`  RECONCILE_PER_PAGE    = ${PER_PAGE}`);
console.log(`  líneas por scan pleno = ${linesPerFullScan}`);
console.log(`  throttle por request  = ${THROTTLE_MS} ms (ZONAMOVIE_MIN_INTERVAL_MS default)`);
console.log(`  lote del tick         = ${BATCH} intents`);
console.log("");

console.log("Costo del tick cuando TODOS los intents del lote necesitan reconcile_first");
console.log("(UN snapshot compartido de GET /lines + 1 GET /lines/{id} de detalle por adoptado)");
console.log("");
console.log("| Intents | Listados snapshot (peor) | Detalles (adoptados) | Requests (peor) | Tiempo throttle 250 ms | Tiempo throttle 1500 ms |");
console.log("|---:|---:|---:|---:|---:|---:|");

function ms(requests, throttle) {
  return ((requests - 1) * throttle) / 1000;
}

function fmt(seconds) {
  if (seconds < 60) return `${seconds.toFixed(1)} s`;
  return `${(seconds / 60).toFixed(1)} min`;
}

for (const n of [1, 10, 25, 50, 100]) {
  const sharedListings = MAX_PAGES; // peor caso: un lote (aun de 1) toca el tope de páginas
  const details = n; // cota: solo los adoptados piden GET /lines/{id}
  const requestsFull = sharedListings + details;
  console.log(
    `| ${n} | ${sharedListings} | ${details} | ${requestsFull} | ${fmt(ms(requestsFull, THROTTLE_MS))} | ${fmt(ms(requestsFull, 1500))} |`,
  );
}

console.log("");
console.log("Lectura:");
console.log(`- Un lote de ${BATCH} intents comparte UN snapshot perezoso: peor caso ${MAX_PAGES} GET /lines totales`);
console.log(`  + ${BATCH} GET /lines/{id} de detalle = ${MAX_PAGES + BATCH} requests (antes: ${BATCH * MAX_PAGES + BATCH}).`);
console.log(`- Con el throttle default (${THROTTLE_MS} ms) ese lote tarda ~${fmt(ms(MAX_PAGES + BATCH, THROTTLE_MS))} solo en espaciado;`);
console.log(`  con 1500 ms (requisito del dev, NO verificado en el repo) ~${fmt(ms(MAX_PAGES + BATCH, 1500))}.`);
console.log("- Las páginas se piden a demanda y se cachean dentro del TTL del snapshot; un ref hallado en la página k");
console.log("  no pide páginas > k para ese ref, pero otro ref del mismo lote puede extender el snapshot hasta el tope.");
console.log("- El scan online suelto (`createProviderOrder` sin lote) mantiene su scan propio; sin estado global compartido.");
