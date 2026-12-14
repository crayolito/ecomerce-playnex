#!/usr/bin/env node
/**
 * Wrapper dbmate — PlayNexStore.
 * Migrate = paso de deploy aparte (nunca boot Next / Dockerfile CMD).
 *
 * Uso:
 *   node scripts/dbmate.mjs status|up|down|new <name>
 *
 * Política de destino:
 * - DSN de test (`*_test`): mismos guards estrictos que el harness
 *   (loopback + puerto canónico + cluster_name).
 * - DSN no-test (prod/QA): imprime host/BD; exige
 *   DBMATE_CONFIRM_DATABASE=<nombre_exacto_bd>; `down` además exige
 *   DBMATE_ALLOW_DOWN=<nombre_exacto_bd>.
 */
import { readFileSync, existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  assertAllowedTestDsn,
  assertLocalTestDbUrl,
  assertTestClusterIdentity,
  isTestDatabaseUrl,
  parseDatabaseUrl,
} from "./pg-test-harness.mjs";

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
 * @param {{ bin?: string, migrationsDir: string, schemaFile: string, args?: string[], noDumpSchema?: boolean }} opts
 */
export function buildDbmateSpawnSpec({
  bin = "dbmate",
  migrationsDir,
  schemaFile,
  args = [],
  noDumpSchema = false,
}) {
  const globalArgs = [
    "--migrations-dir",
    migrationsDir,
    "--schema-file",
    schemaFile,
  ];
  if (noDumpSchema && !args.includes("--no-dump-schema")) {
    globalArgs.push("--no-dump-schema");
  }
  return {
    command: bin,
    args: [...globalArgs, ...args],
    options: { shell: false },
  };
}

/**
 * Política de destino antes de spawn. Exportada para tests (destino simulado).
 *
 * @param {string} connectionString
 * @param {string[]} argv comandos dbmate (up|down|…)
 * @param {NodeJS.ProcessEnv} [env]
 * @param {{ skipCluster?: boolean }} [opts] tests unitarios sin PG
 * @returns {{ mode: "test" | "ops", info: ReturnType<typeof parseDatabaseUrl> }}
 */
export function assertDbmateTargetPolicy(
  connectionString,
  argv,
  env = process.env,
  opts = {},
) {
  const info = parseDatabaseUrl(connectionString);
  const cmd = (argv[0] || "").toLowerCase();
  const isDown = cmd === "down";

  if (isTestDatabaseUrl(connectionString)) {
    assertAllowedTestDsn(connectionString);
    assertLocalTestDbUrl(connectionString, env);
    if (!opts.skipCluster) {
      assertTestClusterIdentity(connectionString);
    }
    console.log(
      `[dbmate] target=test host=${info.hostname} port=${info.port} db=${info.database}`,
    );
    return { mode: "test", info };
  }

  // Ops / prod / QA: sin identidad de test; confirmación explícita por nombre de BD.
  console.log(
    `[dbmate] target=ops host=${info.hostname} port=${info.port} db=${info.database}`,
  );
  const confirm = (env.DBMATE_CONFIRM_DATABASE || "").trim();
  if (!confirm || confirm !== info.database) {
    throw new Error(
      `DBMATE_CONFIRM_REQUIRED: destino no-test db=${info.database} host=${info.hostname}. ` +
        `Re-ejecutá con DBMATE_CONFIRM_DATABASE=${info.database}`,
    );
  }
  if (isDown) {
    const allowDown = (env.DBMATE_ALLOW_DOWN || "").trim();
    if (!allowDown || allowDown !== info.database) {
      throw new Error(
        `DBMATE_DOWN_REFUSED: down sobre db=${info.database} requiere ` +
          `DBMATE_ALLOW_DOWN=${info.database}`,
      );
    }
  }
  return { mode: "ops", info };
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

  let policy;
  try {
    policy = assertDbmateTargetPolicy(url, argv, process.env);
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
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
    noDumpSchema: policy.mode === "test",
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
