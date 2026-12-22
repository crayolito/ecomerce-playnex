#!/usr/bin/env node
/**
 * Migraciones de producción por SSH (wrapper rápido para el deploy).
 *
 * Uso:
 *   node scripts/prod-migrate.mjs status
 *   DBMATE_CONFIRM_DATABASE=playnex_pgprod node scripts/prod-migrate.mjs apply [--no-dump]
 *
 * - Lee las credenciales de ops desde `.env.local` (VPS_SSH_*) sin imprimirlas.
 * - Resuelve el contenedor de Postgres de producción por nombre (`playnexstore-pgprod*`)
 *   o `PROD_PG_CONTAINER`.
 * - `apply` exige confirmación explícita con el nombre exacto de la BD, hace dump
 *   previo por defecto (salvo `--no-dump`) y aplica cada `-- migrate:up` pendiente
 *   en una transacción con registro en `schema_migrations`.
 * - No ejecuta `down` y falla cerrado ante cualquier error de parsing, SSH o SQL.
 */
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const ENV_FILE = join(root, ".env.local");
const DEFAULT_DB = "playnex_pgprod";
const DEFAULT_DB_USER = "playnex_pgprod";
const DEFAULT_DUMPS_DIR = "/root/playnex-dumps";

/** Extrae el cuerpo entre `-- migrate:up` y `-- migrate:down` (o EOF). */
export function extractUpSql(sql) {
  const lines = String(sql).split(/\r?\n/);
  let start = -1;
  let end = lines.length;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (start === -1 && /^--\s*migrate:up\s*$/.test(line)) {
      start = i + 1;
      continue;
    }
    if (start !== -1 && /^--\s*migrate:down\s*$/.test(line)) {
      end = i;
      break;
    }
  }
  if (start === -1) throw new Error("migración sin marcador -- migrate:up");
  const body = lines.slice(start, end).join("\n").trim();
  if (!body) throw new Error("migración con sección up vacía");
  return body;
}

function versionFromFilename(filename) {
  const match = /^(\d{4,})_.+\.sql$/.exec(filename);
  return match ? match[1] : null;
}

/** Carga `db/migrations/*.sql` ordenadas por versión; falla ante nombre inválido o duplicado. */
export function loadLocalMigrations(migrationsDir) {
  const seen = new Map();
  const out = [];
  for (const filename of readdirSync(migrationsDir).filter((f) => f.endsWith(".sql")).sort()) {
    const version = versionFromFilename(filename);
    if (!version) throw new Error(`nombre de migración inválido: ${filename}`);
    if (seen.has(version)) {
      throw new Error(`versión duplicada ${version}: ${seen.get(version)} y ${filename}`);
    }
    seen.set(version, filename);
    const raw = readFileSync(join(migrationsDir, filename), "utf8");
    out.push({ version, filename, upSql: extractUpSql(raw) });
  }
  out.sort((a, b) => Number(a.version) - Number(b.version) || a.version.localeCompare(b.version));
  return out;
}

export function planPending(local, appliedVersions) {
  const applied = new Set(appliedVersions.map((v) => String(v).trim()).filter(Boolean));
  return local
    .filter((m) => !applied.has(m.version))
    .sort((a, b) => Number(a.version) - Number(b.version) || a.version.localeCompare(b.version));
}

export function assertApplyConfirmation(env, dbName) {
  const confirm = (env.DBMATE_CONFIRM_DATABASE || "").trim();
  if (!confirm || confirm !== dbName) {
    throw new Error(
      `DBMATE_CONFIRM_REQUIRED: destino db=${dbName}. Re-ejecutá con DBMATE_CONFIRM_DATABASE=${dbName}`,
    );
  }
  return dbName;
}

export function buildApplySql({ version, upSql }) {
  if (!/^\d{4,}$/.test(String(version))) {
    throw new Error(`versión inválida: ${version}`);
  }
  return [
    "BEGIN;",
    upSql,
    `INSERT INTO public.schema_migrations (version) VALUES ('${version}') ON CONFLICT (version) DO NOTHING;`,
    "COMMIT;",
    "",
  ].join("\n");
}

export function parsePsqlVersions(stdout) {
  return String(stdout)
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => /^\d{4,}$/.test(line));
}

function readEnvFileValue(text, key) {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = new RegExp(`^(?:export\\s+)?${escaped}=(.*)$`, "m").exec(text);
  if (!match) return undefined;
  let value = match[1].trim();
  if (value.length >= 2 && value[0] === value[value.length - 1] && (value[0] === '"' || value[0] === "'")) {
    value = value.slice(1, -1);
  }
  return value;
}

function envValue(env, fileText, key, fallback = "") {
  const fromProcess = env[key];
  if (fromProcess !== undefined && fromProcess !== "") return fromProcess;
  const fromFile = fileText ? readEnvFileValue(fileText, key) : undefined;
  if (fromFile !== undefined && fromFile !== "") return fromFile;
  return fallback;
}

function assertShellToken(label, value, pattern) {
  if (!pattern.test(value)) {
    throw new Error(`${label} inválido para el comando remoto`);
  }
  return value;
}

export function resolveProdConfig(env = process.env, fileText = existsSync(ENV_FILE) ? readFileSync(ENV_FILE, "utf8") : "") {
  const host = assertShellToken(
    "VPS_SSH_ROOT_HOST",
    envValue(env, fileText, "VPS_SSH_ROOT_HOST"),
    /^[A-Za-z0-9._:-]+$/,
  );
  const user = assertShellToken(
    "VPS_SSH_ROOT_USERNAME",
    envValue(env, fileText, "VPS_SSH_ROOT_USERNAME", "root"),
    /^[A-Za-z0-9._-]+$/,
  );
  const password = envValue(env, fileText, "VPS_SSH_ROOT_PASSWORD");
  const container = envValue(env, fileText, "PROD_PG_CONTAINER").trim();
  if (container) assertShellToken("PROD_PG_CONTAINER", container, /^[A-Za-z0-9_.-]+$/);
  const dbName = assertShellToken(
    "PROD_PG_DB",
    envValue(env, fileText, "PROD_PG_DB", DEFAULT_DB).trim(),
    /^[A-Za-z_][A-Za-z0-9_]*$/,
  );
  const dbUser = assertShellToken(
    "PROD_PG_USER",
    envValue(env, fileText, "PROD_PG_USER", DEFAULT_DB_USER).trim(),
    /^[A-Za-z_][A-Za-z0-9_]*$/,
  );
  const dumpsDir = envValue(env, fileText, "PROD_DUMPS_DIR", DEFAULT_DUMPS_DIR).trim();
  if (!/^\/[A-Za-z0-9._/-]+$/.test(dumpsDir)) {
    throw new Error("PROD_DUMPS_DIR inválido");
  }
  return { host, user, password, container, dbName, dbUser, dumpsDir };
}

function sanitize(text, cfg) {
  let out = String(text ?? "");
  if (cfg?.password) out = out.split(cfg.password).join("***");
  return out;
}

function shellQuote(value) {
  return `'${String(value).replace(/'/g, `'"'"'`)}'`;
}

function withContainer(cfg, tail) {
  const resolveContainer = cfg.container
    ? `C=${shellQuote(cfg.container)}`
    : "C=$(docker ps --format '{{.Names}}' | grep -E '^playnexstore-pgprod' | head -n 1)";
  return `${resolveContainer}; test -n "$C" || { echo 'PROD_PG_CONTAINER_NOT_FOUND' >&2; exit 3; }; ${tail}`;
}

function psqlShell(cfg) {
  return withContainer(
    cfg,
    `docker exec -i "$C" psql -X -q -v ON_ERROR_STOP=1 -U ${shellQuote(cfg.dbUser)} -d ${shellQuote(cfg.dbName)} -At`,
  );
}

function runSsh(cfg, remoteCmd, { input, spawn = spawnSync } = {}) {
  if (!cfg.host) throw new Error("falta VPS_SSH_ROOT_HOST en .env.local");
  let tempDir = null;
  let authArgs;
  let env = { ...process.env };
  if (cfg.password) {
    tempDir = mkdtempSync(join(tmpdir(), "prod-migrate-"));
    const askpass = join(tempDir, "askpass.sh");
    writeFileSync(askpass, '#!/bin/sh\nprintf "%s\\n" "$PLAYNEX_SSH_ASKPASS_VALUE"\n', { mode: 0o700 });
    env = {
      ...env,
      SSH_ASKPASS: askpass,
      SSH_ASKPASS_REQUIRE: "force",
      DISPLAY: env.DISPLAY || "none",
      PLAYNEX_SSH_ASKPASS_VALUE: cfg.password,
    };
    authArgs = [
      "-o",
      "PreferredAuthentications=password",
      "-o",
      "PubkeyAuthentication=no",
      "-o",
      "NumberOfPasswordPrompts=1",
    ];
  } else {
    authArgs = ["-o", "BatchMode=yes"];
  }
  try {
    const res = spawn(
      "ssh",
      [
        "-o",
        "ConnectTimeout=15",
        "-o",
        "StrictHostKeyChecking=accept-new",
        ...authArgs,
        `${cfg.user}@${cfg.host}`,
        remoteCmd,
      ],
      { input, encoding: "utf8", env, maxBuffer: 32 * 1024 * 1024 },
    );
    if (res.error) throw res.error;
    return res;
  } finally {
    if (tempDir) rmSync(tempDir, { recursive: true, force: true });
  }
}

function sshError(label, res, cfg) {
  const detail = sanitize(`${res.stderr ?? ""}\n${res.stdout ?? ""}`, cfg).trim().slice(0, 2000);
  return new Error(`${label} falló (exit ${res.status ?? "?"}): ${detail || "sin salida"}`);
}

function queryApplied(cfg) {
  const res = runSsh(cfg, psqlShell(cfg), {
    input: "SELECT version FROM public.schema_migrations ORDER BY version;\n",
  });
  if (res.status !== 0) throw sshError("consulta de schema_migrations", res, cfg);
  return parsePsqlVersions(res.stdout);
}

function timestampId() {
  return new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

function dumpProd(cfg, label) {
  const safeLabel = label.replace(/[^0-9A-Za-z._-]/g, "-").slice(0, 80) || "pending";
  const file = join(cfg.dumpsDir, `pre-prod-migrate-${safeLabel}-${timestampId()}.dump`);
  const target = shellQuote(file);
  const remoteCmd = withContainer(
    cfg,
    `mkdir -p ${shellQuote(cfg.dumpsDir)} && docker exec "$C" pg_dump -U ${shellQuote(cfg.dbUser)} -Fc ${shellQuote(cfg.dbName)} > ${target} && chmod 600 ${target} && docker exec -i "$C" pg_restore --list < ${target} | wc -l`,
  );
  const res = runSsh(cfg, remoteCmd);
  if (res.status !== 0) throw sshError("pg_dump previo", res, cfg);
  const numericLines = String(res.stdout ?? "")
    .trim()
    .split(/\s+/)
    .filter((token) => /^\d+$/.test(token));
  const entries = Number(numericLines[numericLines.length - 1] ?? 0);
  if (!Number.isFinite(entries) || entries <= 0) {
    throw new Error(`pg_dump sin entradas legibles: ${file}`);
  }
  return { file, entries };
}

function applyOne(cfg, migration) {
  const res = runSsh(cfg, psqlShell(cfg), { input: buildApplySql(migration) });
  if (res.status !== 0) throw sshError(`aplicar ${migration.version}`, res, cfg);
}

function usage() {
  console.log(
    [
      "uso:",
      "  node scripts/prod-migrate.mjs status",
      "  DBMATE_CONFIRM_DATABASE=playnex_pgprod node scripts/prod-migrate.mjs apply [--no-dump]",
    ].join("\n"),
  );
}

async function main(argv) {
  const noDump = argv.includes("--no-dump");
  const cmd = argv.find((arg) => !arg.startsWith("--")) ?? "help";
  if (cmd === "help" || argv.includes("--help") || argv.includes("-h")) {
    usage();
    return 0;
  }
  if (cmd !== "status" && cmd !== "apply") {
    usage();
    return 2;
  }

  const cfg = resolveProdConfig(process.env);
  if (cmd === "apply") {
    try {
      assertApplyConfirmation(process.env, cfg.dbName);
    } catch (err) {
      console.error(err instanceof Error ? err.message : String(err));
      return 2;
    }
  }

  const local = loadLocalMigrations(join(root, "db/migrations"));
  const applied = queryApplied(cfg);
  const pending = planPending(local, applied);
  const maxApplied = [...applied].sort().pop() ?? "ninguna";
  console.log(
    `[prod-migrate] target=${cfg.host} db=${cfg.dbName} user=${cfg.dbUser} applied=${applied.length} max=${maxApplied} pending=${pending.length}`,
  );

  if (cmd === "status") {
    if (pending.length === 0) {
      console.log("[prod-migrate] sin migraciones pendientes");
    } else {
      for (const migration of pending) {
        console.log(`  pendiente ${migration.version} ${migration.filename}`);
      }
    }
    return 0;
  }

  if (pending.length === 0) {
    console.log("[prod-migrate] sin migraciones pendientes");
    return 0;
  }

  for (const migration of pending) {
    console.log(`  pendiente ${migration.version} ${migration.filename}`);
  }
  if (noDump) {
    console.log("[prod-migrate] dump omitido por --no-dump");
  } else {
    const dump = dumpProd(cfg, pending.map((m) => m.version).join("-"));
    console.log(`[prod-migrate] dump ${dump.file} (${dump.entries} entradas)`);
  }
  for (const migration of pending) {
    process.stdout.write(`[prod-migrate] aplicando ${migration.version} ${migration.filename} ... `);
    applyOne(cfg, migration);
    console.log("ok");
  }

  const after = queryApplied(cfg);
  const remaining = planPending(local, after);
  if (remaining.length > 0) {
    console.error(
      `[prod-migrate] verificación falló: quedan pendientes ${remaining.map((m) => m.version).join(", ")}`,
    );
    return 1;
  }
  const maxAfter = [...after].sort().pop() ?? "ninguna";
  console.log(`[prod-migrate] verificado applied=${after.length} max=${maxAfter} pending=0`);
  return 0;
}

const isDirect =
  process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirect) {
  main(process.argv.slice(2))
    .then((code) => process.exit(code))
    .catch((err) => {
      console.error(`[prod-migrate] ${err instanceof Error ? err.message : String(err)}`);
      process.exit(1);
    });
}
