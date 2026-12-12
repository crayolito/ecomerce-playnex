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
 * Hallazgo que verifica: `GET /lines` NO filtra por `notes`; cada intent en
 * duda ejecuta SU PROPIO scan paginado. N intents ≠ 1 escaneo compartido.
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
console.log("(cada intent = 1 scan propio + 1 GET /lines/{id} de detalle al adoptar)");
console.log("");
console.log("| Intents | Scan (1 pág) | Scan (pleno) | Requests (pleno) | Tiempo throttle 250 ms | Tiempo throttle 1500 ms |");
console.log("|---:|---:|---:|---:|---:|---:|");

function ms(requests, throttle) {
  return ((requests - 1) * throttle) / 1000;
}

function fmt(seconds) {
  if (seconds < 60) return `${seconds.toFixed(1)} s`;
  return `${(seconds / 60).toFixed(1)} min`;
}

for (const n of [1, 10, 25, 50, 100]) {
  const scanOnePage = n * 1;
  const scanFull = n * MAX_PAGES;
  const requestsFull = scanFull + n; // + detalle con credenciales al adoptar
  console.log(
    `| ${n} | ${scanOnePage} | ${scanFull} | ${requestsFull} | ${fmt(ms(requestsFull, THROTTLE_MS))} | ${fmt(ms(requestsFull, 1500))} |`,
  );
}

console.log("");
console.log("Lectura:");
console.log(`- Un lote de ${BATCH} intents en duda hace HASTA ${BATCH * MAX_PAGES} GET /lines + ${BATCH} de detalle`);
console.log(`  = ${BATCH * MAX_PAGES + BATCH} requests, NO un escaneo compartido.`);
console.log(`- Con el throttle default (${THROTTLE_MS} ms) ese lote tarda ~${fmt(ms(BATCH * MAX_PAGES + BATCH, THROTTLE_MS))} solo en espaciado;`);
console.log(`  con 1500 ms (requisito del dev, NO verificado en el repo) ~${fmt(ms(BATCH * MAX_PAGES + BATCH, 1500))}.`);
console.log(`- Si la línea buscada está en la página k, el scan corta en k: costo esperado = N × E[k].`);
console.log("- Si se exigía un único escaneo compartido por tick: hoy NO existe (N scans independientes).");
