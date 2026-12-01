#!/usr/bin/env node
// Gate "arch" blindado: corre dependency-cruiser y falla si hay violaciones O si no cruzó ningún módulo.
// Por qué: dependency-cruiser no reconoce TypeScript >= 7 (npm instala TS 7 por defecto desde 2026) y en ese
// caso cruza 0 archivos .ts y reporta "no violations" → verde falso. Un gate que no mide nada no da recibo.
// Uso (sdd.receipt.json): "arch": "node .cursor/scripts/sdd/arch-guard.mjs src"
//   args = carpetas a cruzar (default: src). Config: .cursor/dependency-cruiser.cjs
import { spawnSync } from "node:child_process";

const dirs = process.argv.slice(2).length ? process.argv.slice(2) : ["src"];
const r = spawnSync("npx", ["depcruise", ...dirs, "--config", ".cursor/dependency-cruiser.cjs", "--output-type", "json"],
  { encoding: "utf8", shell: process.platform === "win32", maxBuffer: 64 * 1024 * 1024 });
if (r.error || !r.stdout) {
  console.error(`✖ arch: no pude correr dependency-cruiser (${r.error?.message ?? r.stderr?.trim() ?? "sin salida"}). npm i -D dependency-cruiser`);
  process.exit(1);
}
let s;
try { s = JSON.parse(r.stdout).summary; } catch { console.error("✖ arch: salida de depcruise no es JSON:\n" + r.stdout.slice(0, 500)); process.exit(1); }
if (!s.totalCruised) {
  console.error(`✖ arch: 0 módulos cruzados en [${dirs.join(", ")}]. Causas típicas: TypeScript >= 7 (depcruise no lo soporta: fijá typescript@5 en devDependencies) o carpetas equivocadas.`);
  process.exit(1);
}
for (const v of s.violations ?? []) console.error(`  ${v.rule.severity} ${v.rule.name}: ${v.from} → ${v.to}`);
if (s.error > 0) { console.error(`✖ arch: ${s.error} violación(es) de capas (${s.totalCruised} módulos cruzados).`); process.exit(1); }
console.log(`✓ arch: ${s.totalCruised} módulos, ${s.totalDependenciesCruised} dependencias, 0 errores${s.warn ? `, ${s.warn} warnings` : ""}.`);
