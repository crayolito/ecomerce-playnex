/**
 * Migración 0021 (AC-ID-1/2/3, AC-TEST-5) en una base efímera propia del test:
 * apply → rollback bloqueado por cuentas solo-Google → rollback limpio → up.
 * No toca la base de los demás tests (se crea `playnex_google_migration_test`).
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  assertLocalTestDbUrl,
  ensureTestDatabase,
  isHappyPathAvailable,
  resolveTestDatabaseUrl,
  withDatabaseName,
} from "../../scripts/pg-test-harness.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const MIGRATION_0021 = "0021_google_login.sql";
const migrationPath = join(root, "db/migrations", MIGRATION_0021);
const MIGRATION_DB = "playnex_google_migration_test";

function migrationsAfter0021(): string[] {
  const files = readdirSync(join(root, "db/migrations"))
    .filter((file) => file.endsWith(".sql"))
    .sort();
  const index = files.indexOf(MIGRATION_0021);
  assert.ok(index >= 0, `${MIGRATION_0021} debe existir`);
  return files.slice(index + 1);
}

function migrationDbUrl(): string {
  const url = resolveTestDatabaseUrl();
  assert.ok(url, "DSN de test requerido");
  assertLocalTestDbUrl(url);
  return withDatabaseName(url, MIGRATION_DB);
}

function run(script: string, args: string[], url: string) {
  return spawnSync(process.execPath, [join(root, "scripts", script), ...args], {
    cwd: root,
    env: { ...process.env, DATABASE_URL: url, DBMATE_DATABASE_URL: url },
    encoding: "utf8",
  });
}

test("AC-ID-1/2/3: 0021 crea identidades, deja el hash nullable y guarda el rollback", () => {
  assert.equal(existsSync(migrationPath), true);
  const sql = readFileSync(migrationPath, "utf8");
  const up = sql.split("-- migrate:down")[0] ?? "";
  const down = sql.split("-- migrate:down")[1] ?? "";

  // AC-ID-3: orden dentro de up (DROP NOT NULL antes del CREATE TABLE).
  const dropAt = up.indexOf("ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL");
  const createAt = up.indexOf("CREATE TABLE user_identities");
  assert.ok(dropAt > 0);
  assert.ok(createAt > dropAt, "primero DROP NOT NULL, después la tabla");

  assert.match(up, /id\s+uuid PRIMARY KEY DEFAULT uuidv7\(\)/);
  assert.match(up, /user_id\s+uuid NOT NULL REFERENCES users\(id\)/);
  assert.doesNotMatch(up, /ON DELETE CASCADE/i);
  assert.match(up, /provider\s+text NOT NULL CHECK \(provider IN \('google'\)\)/);
  assert.match(up, /email_at_provider citext NOT NULL/);
  assert.match(up, /email_verified\s+boolean NOT NULL/);
  assert.match(up, /UNIQUE \(provider, provider_subject\)/);
  assert.match(up, /UNIQUE \(user_id, provider\)/);
  assert.match(up, /CREATE INDEX ix_user_identities_user/);
  for (const role of ["playnex_app_prod", "playnex_app_qa"]) {
    assert.match(up, new RegExp(`GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE user_identities TO ${role}`));
  }
  // El rollback no borra usuarios y aborta con mensaje si hay solo-Google.
  assert.match(down, /DROP TABLE IF EXISTS user_identities/);
  assert.match(down, /password_hash IS NULL/);
  assert.match(down, /RAISE EXCEPTION 'rollback_blocked/);
  assert.match(down, /SET NOT NULL/);
  assert.doesNotMatch(down, /DELETE FROM users/i);

  const files = readdirSync(join(root, "db/migrations")).filter((file) => file.endsWith(".sql")).sort();
  assert.ok(files.includes(MIGRATION_0021));
});

test("AC-ID-3/AC-TEST-5: apply, aborto del rollback y rollback limpio en BD efímera", async (t) => {
  if (!isHappyPathAvailable()) {
    console.log("MIGRATION_0021_GATED: sin playnex_test — P3.");
    t.skip("playnex_test no disponible");
    return;
  }
  const url = migrationDbUrl();
  const ensured = await ensureTestDatabase(url);
  assert.equal(ensured.database, MIGRATION_DB);

  const bootstrap = run("pg-test-bootstrap.mjs", [], url);
  assert.equal(bootstrap.status, 0, bootstrap.stderr || bootstrap.stdout);

  // Revertir dinámicamente toda migración posterior a 0021 para dejarla como la última
  // aplicada, sin acoplar el test a cuál es la migración más nueva del repo.
  for (const newer of migrationsAfter0021()) {
    const revert = run("dbmate.mjs", ["down"], url);
    assert.equal(revert.status, 0, `revertir ${newer}: ${revert.stderr || revert.stdout}`);
  }

  const pg = (await import("pg")).default;
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  const email = `solo-google-${Date.now()}@test.local`;
  try {
    const columns = await client.query<{ is_nullable: string }>(
      `SELECT is_nullable FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'password_hash'`,
    );
    assert.equal(columns.rows[0]?.is_nullable, "YES");
    const table = await client.query(
      `SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'user_identities'`,
    );
    assert.equal(table.rowCount, 1);

    const user = await client.query<{ id: string }>(
      `INSERT INTO users (email, password_hash) VALUES ($1, NULL) RETURNING id`,
      [email],
    );
    const userId = user.rows[0].id;
    await client.query(
      `INSERT INTO user_identities (user_id, provider, provider_subject, email_at_provider, email_verified)
       VALUES ($1, 'google', $2, $3, true)`,
      [userId, `sub-${Date.now()}`, email],
    );

    // Ahora 0021 es la última aplicada: el siguiente `down` debe intentar su rollback.
    const blocked = run("dbmate.mjs", ["down"], url);
    assert.notEqual(blocked.status, 0, "el rollback debe abortar con cuentas solo-Google");
    assert.match(`${blocked.stdout}\n${blocked.stderr}`, /rollback_blocked/);
    const stillThere = await client.query(
      `SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'user_identities'`,
    );
    assert.equal(stillThere.rowCount, 1, "el DROP de la tabla también se revierte");
    const userIntact = await client.query(`SELECT 1 FROM users WHERE id = $1`, [userId]);
    assert.equal(userIntact.rowCount, 1, "el rollback no borra usuarios");

    await client.query(`DELETE FROM user_identities WHERE user_id = $1`, [userId]);
    await client.query(`DELETE FROM users WHERE id = $1`, [userId]);
  } finally {
    await client.end();
  }

  const down = run("dbmate.mjs", ["down"], url);
  assert.equal(down.status, 0, down.stderr || down.stdout);
  const upAgain = run("dbmate.mjs", ["up"], url);
  assert.equal(upAgain.status, 0, upAgain.stderr || upAgain.stdout);
});

test("AC-TEST-5: ningún módulo llama a Google real (fetch solo inyectado)", () => {
  const dir = join(root, "src/lib/auth/google");
  for (const file of readdirSync(dir).filter((name) => name.endsWith(".ts"))) {
    if (file === "config.ts") continue; // solo constantes de endpoint
    const source = readFileSync(join(dir, file), "utf8");
    const bareFetchCalls = (source.match(/(?<!Fn)\bfetch\(/g) ?? []).length;
    assert.equal(bareFetchCalls, 0, `${file} no debe llamar a fetch real`);
    if (file === "jwks.ts" || file === "token-exchange.ts") {
      assert.match(source, /const fetchFn = deps\.fetchFn \?\? fetch;/, `${file} debe inyectar fetch`);
    }
  }
});
