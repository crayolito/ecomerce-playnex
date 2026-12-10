/**
 * Quoting de dbmate.mjs: rutas con espacios llegan como un solo argv.
 * node --test scripts/dbmate.test.mjs
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { buildDbmateSpawnSpec } from "./dbmate.mjs";

test("buildDbmateSpawnSpec: shell false + rutas con espacio intactas en argv", () => {
  // Fixture autocontenido: tmpdir CON espacio — el invariant es el quoting de argv,
  // no de dónde vive el repo (en WSL/Linux el checkout no tiene espacios).
  const dir = mkdtempSync(join(tmpdir(), "dbmate quote space-"));
  const migrationsDir = join(dir, "db", "migrations");
  const schemaFile = join(dir, ".cursor", "skills", "database schema", "schema.sql");

  assert.match(
    migrationsDir,
    /\s/,
    "fixture: la ruta temporal debe contener un espacio",
  );

  const spec = buildDbmateSpawnSpec({
    migrationsDir,
    schemaFile,
    args: ["status"],
  });

  assert.equal(spec.options.shell, false, "shell:false obligatorio con espacios");
  assert.equal(spec.args[0], "--migrations-dir");
  assert.equal(spec.args[1], migrationsDir);
  assert.equal(spec.args[2], "--schema-file");
  assert.equal(spec.args[3], schemaFile);
  assert.equal(spec.args[4], "status");

  const probe = join(dir, "print-argv.mjs");
  try {
    writeFileSync(
      probe,
      `process.stdout.write(JSON.stringify(process.argv.slice(1)));\n`,
      "utf8",
    );

    const result = spawnSync(process.execPath, [probe, ...spec.args], {
      encoding: "utf8",
      shell: spec.options.shell,
    });

    assert.equal(result.status, 0, result.stderr || "spawn falló");
    const seen = JSON.parse(result.stdout);
    const migIdx = seen.indexOf("--migrations-dir");
    const schIdx = seen.indexOf("--schema-file");
    assert.ok(migIdx >= 0, "falta --migrations-dir en argv recibido");
    assert.ok(schIdx >= 0, "falta --schema-file en argv recibido");
    assert.equal(
      seen[migIdx + 1],
      migrationsDir,
      "migrations-dir partido o alterado por el shell",
    );
    assert.equal(
      seen[schIdx + 1],
      schemaFile,
      "schema-file partido o alterado por el shell",
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
