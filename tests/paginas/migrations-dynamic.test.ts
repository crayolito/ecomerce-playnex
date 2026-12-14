import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const migrationsDir = join(root, "db/migrations");

type CmsMigrations = { contentPages: string[]; legalSeed: string[] };

function discoverCmsMigrations(files: string[]): CmsMigrations {
  const sorted = files.filter((f) => f.endsWith(".sql")).sort();
  return {
    contentPages: sorted.filter((f) => /_content_pages\.sql$/.test(f)),
    legalSeed: sorted.filter((f) => /_seed_legal_pages\.sql$/.test(f)),
  };
}

test("U-08 descubre migraciones CMS por patrón sin fijar número", () => {
  const files = readdirSync(migrationsDir).filter((f) => f.endsWith(".sql")).sort();
  const cms = discoverCmsMigrations(files);
  assert.equal(cms.contentPages.length, 1);
  assert.equal(cms.legalSeed.length, 1);
  assert.match(cms.contentPages[0]!, /^\d{4}_content_pages\.sql$/);
  assert.match(cms.legalSeed[0]!, /^\d{4}_seed_legal_pages\.sql$/);
  assert.ok(files.indexOf(cms.contentPages[0]!) < files.indexOf(cms.legalSeed[0]!));
  // D15: huecos (p. ej. 0012) y orden lexicográfico son aceptados; no se exige consecutividad.
  for (let i = 1; i < files.length; i += 1) {
    assert.ok(files[i - 1]! <= files[i]!, "lista ordenada");
  }
  const fixture = discoverCmsMigrations([
    "0101_content_pages.sql",
    "0103_seed_legal_pages.sql",
    "0104_extra.sql",
    "not-a-migration.txt",
  ]);
  assert.deepEqual(fixture.contentPages, ["0101_content_pages.sql"]);
  assert.deepEqual(fixture.legalSeed, ["0103_seed_legal_pages.sql"]);
});

test("U-08 ningún test nuevo de paginas fija el número de una migración", () => {
  const dir = join(root, "tests/paginas");
  for (const name of readdirSync(dir).filter((f) => f.endsWith(".test.ts"))) {
    const text = readFileSync(join(dir, name), "utf8");
    assert.doesNotMatch(
      text,
      /00(?:1\d|2[0-9])_[a-z0-9_]+\.sql/,
      `${name} no debe hardcodear nombres numéricos de migración`,
    );
  }
});

test("U-08 el guard de 0021 revierte migraciones posteriores dinámicamente", () => {
  const source = readFileSync(join(root, "tests/acceso/google-migration-0021.test.ts"), "utf8");
  assert.match(source, /function migrationsAfter0021\(\)/);
  assert.match(source, /readdirSync\(join\(root, "db\/migrations"\)\)/);
  assert.match(source, /files\.slice\(index \+ 1\)/);
  assert.doesNotMatch(source, /"00(?:2[2-9])_[a-z0-9_]+\.sql"/);
});
