#!/usr/bin/env node
// schema-index.mjs — parte un dump de PostgreSQL (pg_dump / dbmate dump) en piezas que un agente
// puede leer de a poco. Cero dependencias. Determinista: mismo dump → mismos archivos, byte a byte.
//
//   node .cursor/scripts/db/schema-index.mjs            genera/actualiza
//   node .cursor/scripts/db/schema-index.mjs --check    exit 1 si lo generado no coincide con el dump
//
// Fuente: línea "Fuente: <ruta>" en .cursor/skills/database/schema/notes.md (ruta relativa al repo).
// Salida (en .cursor/skills/database/schema/):
//   INDICE.md          una línea por tabla: columnas, PK, a quién apunta, quién la apunta, índices, triggers
//   tablas/<t>.sql     TODO lo de esa tabla junto: CREATE TABLE + defaults + constraints + FKs + índices +
//                      triggers + funciones que usan sus triggers + secuencias + comentarios
//   _global.sql        extensiones, funciones sueltas, settings; migraciones aplicadas resumidas
// El dump completo sigue siendo la fuente; esto se regenera, no se edita a mano.
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, rmSync } from "node:fs";
import { join, resolve, dirname, relative } from "node:path";
import { execSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
let ROOT;
try { ROOT = execSync("git rev-parse --show-toplevel", { cwd: process.cwd(), encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); }
catch { ROOT = resolve(here, "..", "..", ".."); }
const OUT = process.env.SCHEMA_OUT ? resolve(process.env.SCHEMA_OUT) : join(ROOT, ".cursor", "skills", "database", "schema");
const CHECK = process.argv.includes("--check");

function sourcePath() {
  const argSrc = process.argv.slice(2).find((a) => !a.startsWith("--"));
  if (argSrc) return resolve(argSrc);
  const notes = join(OUT, "notes.md");
  const m = existsSync(notes) && readFileSync(notes, "utf8").match(/^\s*-?\s*\**Fuente:?\**:?\s*`?([^`\s]+)`?/mi);
  if (m) return resolve(ROOT, m[1]);
  const fallback = join(OUT, "schema.sql");
  return existsSync(fallback) ? fallback : null;
}

const SRC = sourcePath();
if ((!SRC || !existsSync(SRC)) && CHECK) {
  console.log("· sin esquema declarado (notes.md sin \"Fuente:\"): nada que chequear");
  process.exit(0);
}
if (!SRC || !existsSync(SRC)) {
  console.error(`✖ No encuentro el dump. Poné en ${relative(ROOT, join(OUT, "notes.md"))} una línea "Fuente: <ruta al dump>" (ej. db/schema.sql) o pasala como argumento.`);
  process.exit(2);
}
const dump = readFileSync(SRC, "utf8").replace(/\r\n/g, "\n");

// ---- 1. Bloques de pg_dump: "--\n-- Name: X; Type: T; Schema: S; Owner: O\n--\n\n<sentencias>"
const HDR = /^--\n-- (?:Data for )?Name: (.+?); Type: (.+?); Schema: (.+?); Owner: .*\n--\n/gm;
const heads = [...dump.matchAll(HDR)];
const blocks = heads.map((h, i) => {
  const start = h.index + h[0].length;
  const end = i + 1 < heads.length ? heads[i + 1].index : dump.length;
  let body = dump.slice(start, end);
  const tail = body.search(/\n--\n-- Dbmate schema migrations\n--\n/);
  if (tail >= 0) body = body.slice(0, tail);
  return { name: h[1], type: h[2], schema: h[3], body: body.replace(/\n{3,}/g, "\n\n").trim() };
});
const migrations = [...(dump.match(/INSERT INTO public\.schema_migrations[\s\S]*?;/)?.[0] ?? "").matchAll(/\('([^']+)'\)/g)].map((m) => m[1]);

const unq = (s) => s.replace(/^public\./, "").replace(/"/g, "");
const tables = new Map(); // nombre → { kind, parts[], cols[], pk, fkOut:Set, fkIn:Set, idx, trg, fns:Set }
const ensure = (t, kind = "tabla") => {
  if (!tables.has(t)) tables.set(t, { kind, parts: [], cols: [], pk: null, fkOut: new Set(), fkIn: new Set(), idx: 0, trg: 0, fns: new Set() });
  return tables.get(t);
};
const functions = new Map(); // nombre → body
const global = [];

for (const b of blocks) {
  const first = b.name.split(" ")[0].replace(/"/g, "");
  switch (b.type) {
    case "TABLE": {
      const t = ensure(first);
      t.parts.unshift(b.body);
      const inner = b.body.match(/\(\n([\s\S]*)\n\)/)?.[1] ?? "";
      for (const line of inner.split("\n")) {
        const m = line.match(/^\s{4}("?[a-z_][a-z0-9_]*"?)\s/i);
        if (m && !/^\s{4}CONSTRAINT\b/i.test(line)) t.cols.push(m[1].replace(/"/g, ""));
      }
      break;
    }
    case "VIEW": case "MATERIALIZED VIEW": ensure(first, "vista").parts.unshift(b.body); break;
    case "DEFAULT": case "CONSTRAINT": case "CHECK CONSTRAINT": case "COMMENT": case "ACL": case "POLICY": case "ROW SECURITY": {
      const owner = b.type === "COMMENT" ? (b.body.match(/COMMENT ON (?:TABLE|COLUMN|VIEW) public\.([a-z0-9_"]+)/i)?.[1]?.replace(/"/g, "") ?? null) : first;
      if (owner && tables.has(owner) || (owner && b.type !== "COMMENT")) {
        const t = ensure(owner);
        t.parts.push(b.body);
        if (b.type === "CONSTRAINT" && /PRIMARY KEY \(([^)]+)\)/.test(b.body)) t.pk = b.body.match(/PRIMARY KEY \(([^)]+)\)/)[1];
      } else global.push(b.body);
      break;
    }
    case "FK CONSTRAINT": {
      const t = ensure(first);
      t.parts.push(b.body);
      const ref = b.body.match(/REFERENCES public\.([a-z0-9_"]+)/i)?.[1]?.replace(/"/g, "");
      if (ref) { t.fkOut.add(ref); ensure(ref).fkIn.add(first); }
      break;
    }
    case "INDEX": {
      const on = b.body.match(/ ON (?:ONLY )?public\.([a-z0-9_"]+)/i)?.[1]?.replace(/"/g, "");
      if (on) { const t = ensure(on); t.parts.push(b.body); t.idx++; } else global.push(b.body);
      break;
    }
    case "TRIGGER": {
      const t = ensure(first);
      t.parts.push(b.body); t.trg++;
      const fn = b.body.match(/EXECUTE (?:FUNCTION|PROCEDURE) public\.([a-z0-9_"]+)\(/i)?.[1]?.replace(/"/g, "");
      if (fn) t.fns.add(fn);
      break;
    }
    case "SEQUENCE": case "SEQUENCE OWNED BY": case "SEQUENCE SET": {
      const owned = b.body.match(/OWNED BY public\.([a-z0-9_"]+)\./i)?.[1]?.replace(/"/g, "");
      global.push(b.body);
      if (owned) ensure(owned).parts.push(b.body);
      break;
    }
    case "FUNCTION": case "PROCEDURE": functions.set(first.replace(/\(.*$/, ""), b.body); break;
    default: global.push(b.body);
  }
}
// tablas que solo aparecieron por un FK entrante pero no existen (no debería pasar) → fuera
for (const [n, t] of tables) if (!t.parts.length) tables.delete(n);

// ---- 2. Render
const tok = (s) => Math.ceil(Buffer.byteLength(s, "utf8") / 4);
const stamp = `generado de ${relative(ROOT, SRC)}${migrations.length ? ` (última migración ${migrations[migrations.length - 1]})` : ""} — no editar a mano: node .cursor/scripts/db/schema-index.mjs`;
const files = new Map();
const usedFns = new Set();
const names = [...tables.keys()].sort();
for (const n of names) {
  const t = tables.get(n);
  const fnBodies = [...t.fns].sort().filter((f) => functions.has(f)).map((f) => { usedFns.add(f); return functions.get(f); });
  const body = [`-- ${t.kind}: ${n}`, `-- ${stamp}`, "", ...t.parts, ...(fnBodies.length ? ["", "-- funciones que usan sus triggers", ...fnBodies] : [])].join("\n\n").replace(/\n{3,}/g, "\n\n") + "\n";
  files.set(`tablas/${n}.sql`, body);
}
const loose = [...functions.keys()].sort().filter((f) => !usedFns.has(f));
const globalBody = [`-- global: extensiones, funciones sin trigger, settings`, `-- ${stamp}`, "", ...global, ...loose.map((f) => functions.get(f)),
  migrations.length ? `-- migraciones aplicadas (${migrations.length}): ${migrations[0]} … ${migrations[migrations.length - 1]}` : ""]
  .filter(Boolean).join("\n\n").replace(/\n{3,}/g, "\n\n") + "\n";
files.set("_global.sql", globalBody);

const line = (n) => {
  const t = tables.get(n);
  const cols = t.cols.length ? `${t.cols.length} col: ${t.cols.join(", ")}` : "";
  const bits = [cols, t.pk ? `PK ${t.pk}` : "", t.fkOut.size ? `→ ${[...t.fkOut].sort().join(", ")}` : "", t.fkIn.size ? `← ${[...t.fkIn].sort().join(", ")}` : "",
    t.idx ? `${t.idx} idx` : "", t.trg ? `${t.trg} trg` : "", `~${tok(files.get(`tablas/${n}.sql`))} tok`].filter(Boolean);
  return `- \`${n}\`${t.kind === "vista" ? " (vista)" : ""} — ${bits.join(" | ")}`;
};
const indice = [
  "# Índice del esquema",
  "",
  `> ${stamp}`,
  `> ${names.length} objetos. Cómo se usa: elegí acá las tablas que toca la tarea y leé SOLO \`tablas/<tabla>.sql\` (trae columnas, constraints, FKs, índices, triggers y sus funciones). \`→\` = a quién apunta por FK, \`←\` = quién la apunta. Nunca leas el dump completo.`,
  "",
  ...names.map(line),
  "",
  `Global (extensiones, ${loose.length} funciones sin trigger): \`_global.sql\` (~${tok(globalBody)} tok).`,
  "",
].join("\n");
files.set("INDICE.md", indice);

// ---- 3. Escribir o comparar
const tablasDir = join(OUT, "tablas");
if (CHECK) {
  const stale = [];
  for (const [rel, content] of files) {
    const p = join(OUT, rel);
    if (!existsSync(p) || readFileSync(p, "utf8") !== content) stale.push(rel);
  }
  if (existsSync(tablasDir)) for (const f of readdirSync(tablasDir)) if (!files.has(`tablas/${f}`)) stale.push(`tablas/${f} (sobra)`);
  if (stale.length) {
    console.error(`✖ Índice del esquema desactualizado respecto de ${relative(ROOT, SRC)} (${stale.length} archivo/s: ${stale.slice(0, 5).join(", ")}${stale.length > 5 ? "…" : ""}).\n  Corré: node .cursor/scripts/db/schema-index.mjs`);
    process.exit(1);
  }
  console.log(`✓ índice del esquema al día (${names.length} objetos)`);
} else {
  if (existsSync(tablasDir)) rmSync(tablasDir, { recursive: true, force: true });
  mkdirSync(tablasDir, { recursive: true });
  for (const [rel, content] of files) writeFileSync(join(OUT, rel), content);
  console.log(`✓ ${names.length} objetos → ${relative(ROOT, OUT)}/INDICE.md (~${tok(indice)} tok) + tablas/*.sql + _global.sql`);
}
