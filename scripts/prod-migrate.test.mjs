import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  assertApplyConfirmation,
  buildApplySql,
  extractUpSql,
  loadLocalMigrations,
  parsePsqlVersions,
  planPending,
} from "./prod-migrate.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

test("extractUpSql: solo devuelve la sección up y excluye down", () => {
  const sql = [
    "-- migrate:up",
    "CREATE TABLE demo (id int);",
    "-- migrate:down",
    "DROP TABLE demo;",
    "",
  ].join("\n");
  const up = extractUpSql(sql);
  assert.match(up, /CREATE TABLE demo/);
  assert.doesNotMatch(up, /DROP TABLE demo|migrate:down/);
});

test("extractUpSql: falla si falta el marcador up", () => {
  assert.throws(() => extractUpSql("SELECT 1;"), /migrate:up/);
});

test("loadLocalMigrations: ordena por versión y detecta duplicados", () => {
  const dir = mkdtempSync(join(tmpdir(), "prod-migrate-test-"));
  try {
    writeFileSync(join(dir, "0050_b.sql"), "-- migrate:up\nSELECT 50;\n-- migrate:down\nSELECT 1;\n");
    writeFileSync(join(dir, "0049_a.sql"), "-- migrate:up\nSELECT 49;\n-- migrate:down\nSELECT 1;\n");
    writeFileSync(join(dir, "nota.txt"), "ignorar");
    const migrations = loadLocalMigrations(dir);
    assert.deepEqual(
      migrations.map((m) => m.version),
      ["0049", "0050"],
    );

    writeFileSync(join(dir, "0049_dup.sql"), "-- migrate:up\nSELECT 49;\n-- migrate:down\nSELECT 1;\n");
    assert.throws(() => loadLocalMigrations(dir), /duplicad/i);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("planPending: calcula pendientes sobre las migraciones reales del repo", () => {
  const local = loadLocalMigrations(join(root, "db/migrations"));
  assert.ok(local.some((m) => m.version === "0049"), "falta 0049 en db/migrations");
  const applied = local.filter((m) => m.version !== "0049").map((m) => m.version);
  const pending = planPending(local, applied);
  assert.deepEqual(
    pending.map((m) => m.version),
    ["0049"],
  );
});

test("buildApplySql: transacción + registro en schema_migrations y sin down", () => {
  const sql = buildApplySql({
    version: "0049",
    upSql: "GRANT SELECT ON TABLE public.provider_product_images TO playnex_app_prod;",
  });
  assert.match(sql, /^BEGIN;\n/);
  assert.match(sql, /GRANT SELECT ON TABLE public\.provider_product_images/);
  assert.match(sql, /INSERT INTO public\.schema_migrations \(version\) VALUES \('0049'\)/);
  assert.match(sql, /COMMIT;\n$/);
  assert.throws(
    () => buildApplySql({ version: "0049'; DROP TABLE x; --", upSql: "SELECT 1;" }),
    /versión inválida/,
  );
});

test("assertApplyConfirmation: exige DBMATE_CONFIRM_DATABASE con el nombre exacto", () => {
  assert.throws(
    () => assertApplyConfirmation({}, "playnex_pgprod"),
    /DBMATE_CONFIRM_REQUIRED/,
  );
  assert.throws(
    () => assertApplyConfirmation({ DBMATE_CONFIRM_DATABASE: "playnexstore_qa" }, "playnex_pgprod"),
    /DBMATE_CONFIRM_REQUIRED/,
  );
  assert.equal(
    assertApplyConfirmation({ DBMATE_CONFIRM_DATABASE: "playnex_pgprod" }, "playnex_pgprod"),
    "playnex_pgprod",
  );
});

test("parsePsqlVersions: parsea salida -At y descarta ruido", () => {
  assert.deepEqual(parsePsqlVersions("0047\n0048\n0049\n"), ["0047", "0048", "0049"]);
  assert.deepEqual(parsePsqlVersions("NOTICE: algo\n0048\n\n"), ["0048"]);
});
