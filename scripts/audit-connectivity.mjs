#!/usr/bin/env node
/**
 * Matriz de conectividad (A): BD → data → application → ruta/acción → UI → test.
 *
 * Estático y de solo lectura. Responde tres preguntas con evidencia:
 *   1) ¿Qué tablas de la BD no lee ni escribe ningún archivo de `src/`?
 *   2) ¿Qué Server Actions exportadas no tienen ningún consumidor fuera de
 *      `actions/` (acción sin UI)?
 *   3) ¿Qué componentes exportados no se importan en ningún otro archivo
 *      (UI sin ruta)?
 *
 * Uso: node scripts/audit-connectivity.mjs
 * DSN: `DATABASE_URL_TEST` o `reports/mutation/local-pg.env`.
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { Pool } from "pg";

const ROOT = resolve(process.cwd());
const SRC = join(ROOT, "src");

function dsn() {
  if (process.env.DATABASE_URL_TEST) return process.env.DATABASE_URL_TEST;
  const file = join(ROOT, "reports/mutation/local-pg.env");
  if (!existsSync(file)) return null;
  const match = /^\s*DATABASE_URL_TEST\s*=\s*(.+)$/m.exec(readFileSync(file, "utf8"));
  return match ? match[1].trim().replace(/^["']|["']$/g, "") : null;
}

function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    const stat = statSync(path);
    if (stat.isDirectory()) walk(path, out);
    else if (/\.(ts|tsx|mjs)$/.test(path)) out.push(path);
  }
  return out;
}

const files = walk(SRC);
const sources = files.map((file) => ({ file, rel: relative(ROOT, file), text: readFileSync(file, "utf8") }));

const TABLE_RE = /\b(?:FROM|JOIN|INTO|UPDATE)\s+(?:public\.)?([a-z_][a-z0-9_]*)/g;
function tableUsage(table) {
  const reads = [];
  const writes = [];
  for (const source of sources) {
    const re = new RegExp(`\\b(FROM|JOIN|INSERT\\s+INTO|UPDATE)\\s+(?:public\\.)?${table}\\b`, "g");
    let match;
    while ((match = re.exec(source.text)) !== null) {
      (match[1].startsWith("INSERT") || match[1] === "UPDATE" ? writes : reads).push(source.rel);
    }
  }
  return { reads: [...new Set(reads)], writes: [...new Set(writes)] };
}

const ACTIONS_RE = new RegExp(`export\\s+async\\s+function\\s+([A-Za-z0-9_]+Action)\\b`, "g");
function actionsWithoutUi() {
  const exported = [];
  for (const source of sources) {
    if (!source.rel.includes("/actions/")) continue;
    ACTIONS_RE.lastIndex = 0;
    let match;
    while ((match = ACTIONS_RE.exec(source.text)) !== null) {
      exported.push({ name: match[1], file: source.rel });
    }
  }
  const orphans = [];
  for (const action of exported) {
    const consumers = sources.filter(
      (source) => source.file !== join(ROOT, action.file) && !source.rel.includes("/actions/") && new RegExp(`\\b${action.name}\\b`).test(source.text),
    );
    if (consumers.length === 0) orphans.push(action);
  }
  return { total: exported.length, orphans };
}

const COMPONENT_RE = /export\s+(?:function|const)\s+([A-Z][A-Za-z0-9_]*)/g;
function componentsWithoutConsumer() {
  const components = [];
  for (const source of sources) {
    if (!source.rel.includes("/components/")) continue;
    COMPONENT_RE.lastIndex = 0;
    let match;
    while ((match = COMPONENT_RE.exec(source.text)) !== null) {
      components.push({ name: match[1], file: source.rel });
    }
  }
  const orphans = [];
  for (const component of components) {
    const consumers = sources.filter((source) => {
      if (source.file === join(ROOT, component.file)) return false;
      if (source.rel.endsWith(".smoke.mjs")) return false;
      return new RegExp(`\\b${component.name}\\b`).test(source.text);
    });
    if (consumers.length === 0) orphans.push(component);
  }
  return { total: components.length, orphans };
}

function componentRouteHint(component) {
  // Heurística: el componente se referencia por nombre en una page.tsx cuando
  // el archivo vive en la misma feature. Para el informe es solo una pista.
  return component;
}

const connection = dsn();
if (!connection) {
  console.error("Falta DATABASE_URL_TEST (exportada o en reports/mutation/local-pg.env).");
  process.exit(1);
}

const pool = new Pool({ connectionString: connection, max: 1 });
try {
  const tables = await pool.query(
    `SELECT table_name FROM information_schema.tables
     WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
     ORDER BY table_name`,
  );
  const rows = [];
  for (const { table_name: table } of tables.rows) {
    const usage = tableUsage(table);
    if (usage.reads.length === 0 && usage.writes.length === 0) rows.push(table);
  }
  console.log(`Tablas sin ninguna referencia en src/: ${rows.length}`);
  for (const table of rows) console.log(`  - ${table}`);

  const actions = actionsWithoutUi();
  console.log(`\nServer Actions exportadas: ${actions.total}; sin consumidor fuera de actions/: ${actions.orphans.length}`);
  for (const action of actions.orphans) console.log(`  - ${action.name}  (${action.file})`);

  const components = componentsWithoutConsumer();
  console.log(`\nComponentes exportados: ${components.total}; sin consumidor fuera del propio archivo: ${components.orphans.length}`);
  for (const component of components.orphans) console.log(`  - ${component.name}  (${componentRouteHint(component).file})`);
} finally {
  await pool.end();
}
