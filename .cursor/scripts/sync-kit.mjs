#!/usr/bin/env node
// sync-kit.mjs — sincroniza el kit .cursor de ESTE repo desde una fuente única.
// La fuente puede ser: (a) una carpeta local con un .cursor (ej. ../cursor-kit)
//                      (b) una URL git (https://... o *.git): se clona a un temp y se usa su .cursor.
// JAMÁS toca los archivos listados en kit.manifest.json → "local" (config de este proyecto),
// ni borra archivos extra locales: solo sobreescribe/agrega archivos del kit.
//
// Uso:  node .cursor/scripts/sync-kit.mjs <fuente> [--dry]
// Ej.:  node .cursor/scripts/sync-kit.mjs ../cursor-kit
//       node .cursor/scripts/sync-kit.mjs https://github.com/vos/cursor-kit.git --dry
import { execFileSync } from "node:child_process";
import {
  cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, chmodSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const DEST = dirname(here); // .cursor de este repo
const arg = process.argv[2];
const dry = process.argv.includes("--dry");
if (!arg) { console.error("uso: sync-kit.mjs <carpeta-kit | url-git> [--dry]"); process.exit(2); }

// 1. Resolver la fuente
let src = arg, tmp = null;
if (/^https?:\/\/|\.git$/.test(arg)) {
  tmp = mkdtempSync(join(tmpdir(), "kit-"));
  execFileSync("git", ["clone", "-q", "--depth", "1", arg, tmp], { stdio: "inherit" });
  src = tmp;
}
if (existsSync(join(src, ".cursor"))) src = join(src, ".cursor");
if (!existsSync(join(src, "rules"))) { console.error(`✖ ${arg} no parece un kit (.cursor sin rules/)`); process.exit(2); }

// 2. Lista de locales (los del destino mandan; si no hay manifest, defaults seguros)
const defaults = ["sdd.paths.json", "sdd.receipt.json", "sdd.worktrees.json", "mcp.json", "rules/project.mdc", "kit.manifest.json", "contracts.lock.json"];
// Unión de los locales del DESTINO y de la FUENTE: si la fuente es otro proyecto (no un kit limpio),
// sus datos (esquema, topología, scripts de su infra) jamás viajan a este.
const readLocals = (dir) => { try { return JSON.parse(readFileSync(join(dir, "kit.manifest.json"), "utf8")).local ?? []; } catch { return []; } };
const locals = [...new Set([...defaults, ...readLocals(DEST), ...readLocals(src)])];
const isLocal = (rel) => locals.some((l) => rel === l || rel.startsWith(l.replace(/\/$/, "") + "/"));

// 3. Copiar kit → destino, saltando locales
const changed = [], skipped = [];
function walk(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const abs = join(dir, e.name);
    const rel = relative(src, abs).split(sep).join("/");
    if (rel === ".git" || rel.startsWith(".git/")) continue;
    if (e.isDirectory()) { walk(abs); continue; }
    if (isLocal(rel)) { skipped.push(rel); continue; }
    const dest = join(DEST, rel);
    const differs = !existsSync(dest) || readFileSync(abs).compare(readFileSync(dest)) !== 0;
    if (!differs) continue;
    changed.push(rel);
    if (!dry) cpSync(abs, dest);
  }
}
walk(src);

// 4. Hooks: git en Windows/copias pierde el bit de ejecución
if (!dry) {
  const hooksDir = join(DEST, "githooks");
  if (existsSync(hooksDir)) for (const h of readdirSync(hooksDir)) { try { chmodSync(join(hooksDir, h), 0o755); } catch {} }
}
if (tmp) rmSync(tmp, { recursive: true, force: true });

console.log(`${dry ? "🔍 dry-run" : "✅ sync"} desde ${arg}`);
console.log(changed.length ? `  actualizados (${changed.length}):\n    ${changed.join("\n    ")}` : "  sin cambios");
if (skipped.length) console.log(`  locales intactos: ${skipped.join(", ")}`);
if (!dry && changed.some((c) => c.startsWith("githooks/"))) console.log("  ↻ hooks cambiaron: corré  sh .cursor/setup.sh");
