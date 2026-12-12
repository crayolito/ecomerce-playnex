#!/usr/bin/env node
/**
 * Config del scheduler derivada del registro (specs/ops §1.3, AC-OPS4/18).
 *
 * Imprime UNA línea JSON por tick `active`, ordenada por `id`, con el orden de
 * llaves fijo del contrato: id, method, route, auth, cadence, timeoutSeconds,
 * failurePolicy, onOverlap — y `providerParam` como novena llave sólo en los
 * dos ticks de proveedores.
 *
 * El repositorio no sabe qué proveedores están habilitados: se imprime una
 * línea por tick y `docs/ops/scheduler.md` documenta la expansión por proveedor.
 * No imprime secretos: `auth` es el esquema, nunca el valor.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);

/** Llaves y orden del contrato de disparo. */
export const CONFIG_KEYS = [
  "id",
  "method",
  "route",
  "auth",
  "cadence",
  "timeoutSeconds",
  "failurePolicy",
  "onOverlap",
];
export const PROVIDER_KEY = "providerParam";

export async function loadRegistry() {
  const ts = require("typescript");
  const at = join(root, "src/lib/ops/tick-registry.ts");
  const { outputText } = ts.transpileModule(readFileSync(at, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    fileName: at,
  });
  const dir = mkdtempSync(join(tmpdir(), "pns-ops-config-"));
  const file = join(dir, "tick-registry.mjs");
  writeFileSync(file, outputText);
  try {
    const mod = await import(pathToFileURL(file).href);
    return mod.TICK_REGISTRY;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export function configLine(tick) {
  const line = {};
  for (const key of CONFIG_KEYS) line[key] = tick[key];
  if (tick.providerParam) line[PROVIDER_KEY] = tick.providerParam;
  return JSON.stringify(line);
}

export async function configLines() {
  const registry = await loadRegistry();
  return registry
    .filter((tick) => tick.status === "active")
    .sort((a, b) => a.id.localeCompare(b.id))
    .map(configLine);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  for (const line of await configLines()) console.log(line);
}
