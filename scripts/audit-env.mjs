#!/usr/bin/env node
/**
 * Auditoría de variables de entorno (SOLO nombres y estado).
 *
 * Regla del encargo: NUNCA imprimir valores de `.env` / `.env.local`. Este
 * script no los imprime ni los persiste: lee los archivos, calcula el estado
 * (`definida` / `vacia` / `placeholder` / `ausente`) y descarta el valor.
 *
 * Uso:
 *   node scripts/audit-env.mjs                 # resumen legible
 *   node scripts/audit-env.mjs --json          # salida máquina
 *   node scripts/audit-env.mjs --write docs/ops/env-produccion.md
 *
 * Fuentes de "variables que el código lee":
 *   - `process.env.X` / `process.env["X"]` y `env.X` cuando `env` es
 *     `process.env` (patrón del proyecto: `const env = process.env`).
 *   - `.env.example` como contrato de despliegue.
 * Archivos de valores: `.env` y `.env.local` (si existen).
 */
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

const ROOT = resolve(process.cwd());
const SCAN_DIRS = ["src", "scripts", "next.config.ts", "emails"];
const VALUE_FILES = [".env", ".env.local", ".env.production"];
const EXAMPLE_FILE = ".env.example";

const SKIP_DIRS = new Set(["node_modules", ".next", ".git", "coverage", "reports", "docs", "specs", "tests"]);
const SKIP_FILES = new Set(["audit-env.mjs"]);

/** `process.env.X`, `process.env["X"]`, `process.env['X']`. */
const RE_PROCESS_ENV = /process\.env(?:\.([A-Za-z_][A-Za-z0-9_]*)|\[\s*["'`]([A-Za-z_][A-Za-z0-9_]*)["'`]\s*\])/g;
/** `env.X` dentro de archivos que declaran `const env = process.env`. */
const RE_LOCAL_ENV = /\benv\.([A-Za-z_][A-Za-z0-9_]*)/g;

/** Placeholders conocidos: valor de ejemplo, no secreto real. */
const PLACEHOLDER_RE = /^(tu[_-]?|your[_-]?|changeme|change[_-]?me|cambiar|placeholder|example|ejemplo|xxx+|<.*>|\.\.\.)$/i;

function walk(path, out) {
  const stat = statSync(path);
  if (stat.isDirectory()) {
    for (const entry of readdirSync(path)) {
      if (SKIP_DIRS.has(entry)) continue;
      walk(join(path, entry), out);
    }
    return;
  }
  if (!/\.(ts|tsx|mts|cts|js|mjs|cjs)$/.test(path)) return;
  if (SKIP_FILES.has(path.split("/").pop())) return;
  out.push(path);
}

function collectCodeReads() {
  const files = [];
  for (const entry of SCAN_DIRS) {
    const abs = join(ROOT, entry);
    if (!existsSync(abs)) continue;
    const stat = statSync(abs);
    if (stat.isDirectory()) walk(abs, files);
    else if (/\.(ts|mts|cts|js|mjs|cjs)$/.test(abs)) files.push(abs);
  }
  const reads = new Map(); // nombre -> Set(archivo relativo)
  for (const file of files) {
    const text = readFileSync(file, "utf8");
    const rel = relative(ROOT, file);
    // El proyecto pasa `process.env` como default (`env: Record<...> = process.env`)
    // y dentro usa `env.X`; con detectar `process.env` en el archivo alcanza.
    const usesProcessEnvAlias = text.includes("process.env");
    for (const re of usesProcessEnvAlias ? [RE_PROCESS_ENV, RE_LOCAL_ENV] : [RE_PROCESS_ENV]) {
      re.lastIndex = 0;
      let match;
      while ((match = re.exec(text)) !== null) {
        const name = match[1] ?? match[2];
        if (!name || !/^[A-Z0-9_]+$/.test(name)) continue;
        if (!reads.has(name)) reads.set(name, new Set());
        reads.get(name).add(rel);
      }
    }
  }
  return reads;
}

/** Parsea un archivo KEY=VALUE sin exponer el valor. */
function parseEnvFile(file) {
  const abs = join(ROOT, file);
  if (!existsSync(abs)) return { present: false, entries: new Map(), commented: new Set() };
  const entries = new Map();
  const commented = new Set();
  const lines = readFileSync(abs, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    // `# KEY=...` = declarada en la plantilla pero sin valor efectivo.
    const commentedMatch = /^#\s*([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(trimmed);
    if (commentedMatch) {
      commented.add(commentedMatch[1]);
      continue;
    }
    if (trimmed.startsWith("#")) continue;
    const match = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$/.exec(trimmed);
    if (!match) continue;
    const [, name, rawValue] = match;
    const value = rawValue.trim().replace(/^["']|["']$/g, "");
    entries.set(name, value);
  }
  return { present: true, entries, commented };
}

function stateOf(value) {
  if (value === undefined) return "ausente";
  if (value === "") return "vacia";
  if (PLACEHOLDER_RE.test(value)) return "placeholder";
  if (/localhost|127\.0\.0\.1|:5433|smtp\.example|example\.com/i.test(value)) return "local/demo";
  return "definida";
}

function audit() {
  const reads = collectCodeReads();
  const example = parseEnvFile(EXAMPLE_FILE);
  const values = VALUE_FILES.map((file) => ({ file, ...parseEnvFile(file) }));
  const byFile = (name) => {
    const hit = values.find((group) => group.entries.has(name));
    return hit ? hit.file : null;
  };
  const rows = [];
  const SYSTEM_VARS = new Set(["PATH", "HOME", "LOCALAPPDATA", "APPDATA", "TMPDIR", "TZ", "NODE_OPTIONS", "LANG", "PWD", "SHELL", "USER", "NODE_ENV"]);
  for (const name of [...reads.keys()].filter((name) => !SYSTEM_VARS.has(name)).sort()) {
    rows.push({
      name,
      readIn: [...reads.get(name)].sort(),
      example: example.entries.has(name)
        ? stateOf(example.entries.get(name))
        : example.commented.has(name)
          ? "declarada (comentada)"
          : "no está en .env.example",
      files: values.map((group) => ({ file: group.file, present: group.present, state: stateOf(group.entries.get(name)) })),
      definedIn: byFile(name),
    });
  }
  const exampleOnly = [...new Set([...example.entries.keys(), ...example.commented.keys()])]
    .filter((name) => !reads.has(name))
    .sort()
    .map((name) => ({ name, example: example.entries.has(name) ? stateOf(example.entries.get(name)) : "declarada (comentada)" }));
  return { rows, exampleOnly, valueFiles: values.map((v) => ({ file: v.file, present: v.present })) };
}

function renderMarkdown(result) {
  const lines = [];
  lines.push("# Variables de entorno para producción (Dokploy)");
  lines.push("");
  lines.push("> Generado por `scripts/audit-env.mjs`. Solo **nombres y estado**; este archivo no");
  lines.push("> contiene ni puede contener valores. Estados: `definida`, `vacia`, `placeholder`,");
  lines.push("> `local/demo`, `ausente`, `no está en .env.example`.");
  lines.push("");
  const present = result.valueFiles.filter((f) => f.present).map((f) => f.file);
  const absent = result.valueFiles.filter((f) => !f.present).map((f) => f.file);
  lines.push(`Archivos de valores encontrados: ${present.length ? present.join(", ") : "ninguno"}.`);
  if (absent.length) lines.push(`Archivos de valores ausentes en este worktree: ${absent.join(", ")}.`);
  lines.push("");
  lines.push("## Variables que el código lee");
  lines.push("");
  lines.push("| Variable | ¿En .env.example? | Estado en archivos de valores | Leída en |");
  lines.push("|---|---|---|---|");
  for (const row of result.rows) {
    const state = row.definedIn
      ? `${row.files.find((f) => f.file === row.definedIn)?.state} (${row.definedIn})`
      : "ausente en todos";
    const readIn = row.readIn.length > 3 ? `${row.readIn.slice(0, 3).join("<br>")}<br>… (${row.readIn.length})` : row.readIn.join("<br>");
    lines.push(`| \`${row.name}\` | ${row.example} | ${state} | ${readIn} |`);
  }
  lines.push("");
  lines.push("## Declaradas en .env.example que ningún archivo lee");
  lines.push("");
  for (const row of result.exampleOnly) lines.push(`- \`${row.name}\` — estado en la plantilla: ${row.example}`);
  lines.push("");
  return lines.join("\n");
}

const result = audit();
if (process.argv.includes("--json")) {
  console.log(JSON.stringify(result, null, 2));
} else {
  const writeIndex = process.argv.indexOf("--write");
  if (writeIndex !== -1) {
    const target = resolve(ROOT, process.argv[writeIndex + 1] ?? "docs/ops/env-produccion.md");
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, renderMarkdown(result), "utf8");
    console.log(`escrito: ${relative(ROOT, target)}`);
  } else {
    for (const row of result.rows) {
      const state = row.definedIn
        ? `${row.files.find((f) => f.file === row.definedIn)?.state} @ ${row.definedIn}`
        : "ausente";
      console.log(`${row.name.padEnd(34)} example=${row.example.padEnd(18)} valores=${state}`);
    }
  }
}
