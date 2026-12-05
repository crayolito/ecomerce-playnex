#!/usr/bin/env node
/**
 * Wrapper dbmate — PlayNexStore.
 * Migrate = paso de deploy aparte (nunca boot Next / Dockerfile CMD).
 *
 * Uso:
 *   node scripts/dbmate.mjs status|up|down|new <name>
 *
 * Requiere binario `dbmate` en PATH y DATABASE_URL / DBMATE_DATABASE_URL
 * (rol migrador o playnex_test vía túnel :15437).
 *
 * Spawn de migrate con shell:false para que rutas con espacios (Windows)
 * lleguen como un solo argv a dbmate.
 */
import { readFileSync, existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const configPath = join(root, ".dbmate.yml");

function loadConfig() {
  const defaults = {
    migrations_dir: "db/migrations",
    schema_file: ".cursor/skills/database/schema/schema.sql",
  };
  if (!existsSync(configPath)) return defaults;
  const text = readFileSync(configPath, "utf8");
  const out = { ...defaults };
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*(migrations_dir|schema_file)\s*:\s*(.+?)\s*$/);
    if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
  return out;
}

/**
 * Candidatos fuera del PATH del proceso (shells de agente suelen traer PATH mínimo).
 * @returns {string[]}
 */
function fallbackDbmateBins() {
  const home = homedir();
  const local = process.env.LOCALAPPDATA || "";
  const dirs = [
    join(home, "bin"),
    join(home, "go", "bin"),
    join(home, "scoop", "shims"),
    local ? join(local, "Temp", "dbmate-bin") : null,
    local ? join(local, "Microsoft", "WinGet", "Links") : null,
  ].filter(Boolean);
  const names =
    process.platform === "win32" ? ["dbmate.exe", "dbmate"] : ["dbmate"];
  /** @type {string[]} */
  const out = [];
  for (const dir of dirs) {
    for (const name of names) {
      out.push(join(dir, name));
    }
  }
  return out;
}

/**
 * Si el binario está fuera del PATH, prepende su dir para hijos (Stryker / node --test).
 * @param {string} binPath
 */
function prependBinDirToPath(binPath) {
  const dir = dirname(binPath);
  const key = process.platform === "win32" ? "Path" : "PATH";
  const cur = process.env[key] || process.env.PATH || "";
  const parts = cur.split(process.platform === "win32" ? ";" : ":");
  if (parts.some((p) => p.toLowerCase() === dir.toLowerCase())) return;
  const next = `${dir}${process.platform === "win32" ? ";" : ":"}${cur}`;
  process.env.PATH = next;
  if (process.platform === "win32") process.env.Path = next;
}

/**
 * Resuelve ruta absoluta a dbmate(.exe) para spawn con shell:false
 * (Windows no ejecuta .cmd/.exe del PATH sin shell).
 * @returns {string}
 */
function resolveDbmatePath() {
  const finder = process.platform === "win32" ? "where.exe" : "which";
  const found = spawnSync(finder, ["dbmate"], {
    encoding: "utf8",
    shell: false,
  });
  if (found.status === 0) {
    const first = found.stdout
      .split(/\r?\n/)
      .map((s) => s.trim())
      .find(Boolean);
    if (first) return first;
  }
  for (const cand of fallbackDbmateBins()) {
    if (existsSync(cand)) return cand;
  }
  return "dbmate";
}

/**
 * Asegura dbmate usable en este proceso y en hijos (PATH).
 * @returns {string} ruta al binario
 */
export function ensureDbmateOnPath() {
  const probe = spawnSync("dbmate", ["--version"], {
    encoding: "utf8",
    shell: true,
  });
  if (probe.status === 0) {
    const resolved = resolveDbmatePath();
    if (resolved !== "dbmate") prependBinDirToPath(resolved);
    return resolved;
  }
  for (const cand of fallbackDbmateBins()) {
    if (!existsSync(cand)) continue;
    prependBinDirToPath(cand);
    const again = spawnSync(cand, ["--version"], {
      encoding: "utf8",
      shell: false,
    });
    if (again.status === 0) return cand;
  }
  throw new Error(
    "dbmate no está en PATH ni en ~/bin (u otros fallbacks). Instalá el CLI: https://github.com/amacneil/dbmate",
  );
}

function findDbmate() {
  try {
    return ensureDbmateOnPath();
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
}

/**
 * Spec de spawn para migrate: shell:false + argv con rutas completas
 * (espacios intactos — no pasar por cmd.exe).
 *
 * @param {{ bin?: string, migrationsDir: string, schemaFile: string, args?: string[] }} opts
 * @returns {{ command: string, args: string[], options: { shell: false } }}
 */
export function buildDbmateSpawnSpec({
  bin = "dbmate",
  migrationsDir,
  schemaFile,
  args = [],
}) {
  return {
    command: bin,
    args: [
      "--migrations-dir",
      migrationsDir,
      "--schema-file",
      schemaFile,
      ...args,
    ],
    options: { shell: false },
  };
}

function main(argv) {
  const cfg = loadConfig();
  if (argv.length === 0) {
    console.error("Uso: node scripts/dbmate.mjs <status|up|down|new> ...");
    console.error(
      "Migrate es paso de deploy aparte — no lo corras desde el boot de Next.",
    );
    process.exit(1);
  }

  const url = process.env.DBMATE_DATABASE_URL || process.env.DATABASE_URL;
  if (!url) {
    console.error(
      "Falta DATABASE_URL o DBMATE_DATABASE_URL (DSN del migrador / playnex_test).",
    );
    process.exit(1);
  }

  const dbmate = findDbmate();
  const migrationsDir = resolve(root, cfg.migrations_dir);
  const schemaFile = resolve(root, cfg.schema_file);
  const spec = buildDbmateSpawnSpec({
    bin: dbmate,
    migrationsDir,
    schemaFile,
    args: argv,
  });

  const result = spawnSync(spec.command, spec.args, {
    cwd: root,
    env: { ...process.env, DATABASE_URL: url },
    stdio: "inherit",
    ...spec.options,
  });

  process.exit(result.status ?? 1);
}

const isDirect =
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirect) {
  main(process.argv.slice(2));
}
