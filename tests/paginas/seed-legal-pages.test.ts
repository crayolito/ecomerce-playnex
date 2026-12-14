import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  createEphemeralTestDatabase,
  dropEphemeralTestDatabase,
  isHappyPathAvailable,
} from "../../scripts/pg-test-harness.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const migrationsDir = join(root, "db/migrations");
const seedFile =
  readdirSync(migrationsDir).find((f) => /_seed_legal_pages\.sql$/.test(f)) ?? "";
const seedPath = join(migrationsDir, seedFile);
const PLACEHOLDER = "<p>Contenido pendiente de aprobación legal.</p>";
const migrationFiles = readdirSync(migrationsDir).filter((f) => f.endsWith(".sql")).sort();
const seedIndex = migrationFiles.indexOf(seedFile);
const migrationsAfterSeed = seedIndex >= 0 ? migrationFiles.length - 1 - seedIndex : 0;

function runDbmate(cmd: string, url: string) {
  return spawnSync(process.execPath, [join(root, "scripts/dbmate.mjs"), cmd], {
    cwd: root,
    env: { ...process.env, DATABASE_URL: url, DBMATE_DATABASE_URL: url },
    encoding: "utf8",
  });
}

function runDbmateDownTimes(url: string, times: number) {
  for (let i = 0; i < times; i += 1) {
    const result = runDbmate("down", url);
    assert.equal(result.status, 0, result.stderr || result.stdout);
  }
}

test("U-07 estático: seed placeholder sin contenido inventado y down guardado", () => {
  assert.ok(seedFile.endsWith("_seed_legal_pages.sql"));
  assert.equal(existsSync(seedPath), true);
  const sql = readFileSync(seedPath, "utf8");
  const [up, down] = sql.split("-- migrate:down");
  assert.ok(up && down);
  assert.match(up, /INSERT INTO content_pages \(slug, title, html, status\)/);
  assert.match(up, /'terminos', 'Términos y condiciones'/);
  assert.match(up, /'privacidad', 'Política de privacidad'/);
  assert.equal(up.split(PLACEHOLDER).length - 1, 2);
  assert.match(up, /ON CONFLICT \(slug\) DO NOTHING/);
  assert.doesNotMatch(up, /content_page_versions/);
  assert.match(down, /RAISE EXCEPTION 'rollback_blocked: dump y OK del dev'/);
  assert.match(down, /SELECT 1 FROM content_page_versions/);
  assert.match(down, /DELETE FROM content_pages WHERE slug IN \('terminos', 'privacidad'\)/);
  assert.doesNotMatch(down, /DELETE FROM content_page_versions/);
});

test("U-07 seed en base efímera: draft/placeholder, down limpio y down guardado", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("PG no disponible");
    return;
  }
  const { url } = await createEphemeralTestDatabase("seed0026");
  const pg = (await import("pg")).default;
  const connect = async () => {
    const client = new pg.Client({ connectionString: url });
    await client.connect();
    return client;
  };
  try {
    const sql = readFileSync(seedPath, "utf8");
    const upSql = (sql.split("-- migrate:down")[0] ?? "").replace("-- migrate:up", "").trim();

    const client = await connect();
    try {
      const rows = await client.query(
        `SELECT slug, title, html, status, version, published_version_id, created_by, updated_by
         FROM content_pages WHERE slug IN ('terminos', 'privacidad') ORDER BY slug`,
      );
      assert.equal(rows.rowCount, 2);
      assert.deepEqual(
        rows.rows.map((r) => [r.slug, r.title, r.html, r.status, r.version, r.published_version_id, r.created_by, r.updated_by]),
        [
          ["privacidad", "Política de privacidad", PLACEHOLDER, "draft", 1, null, null, null],
          ["terminos", "Términos y condiciones", PLACEHOLDER, "draft", 1, null, null, null],
        ],
      );
      const versions = await client.query(
        `SELECT 1 FROM content_page_versions v JOIN content_pages p ON p.id = v.page_id
         WHERE p.slug IN ('terminos', 'privacidad')`,
      );
      assert.equal(versions.rowCount, 0);
      const published = await client.query(
        `SELECT slug FROM content_pages
         WHERE slug IN ('terminos', 'privacidad') AND status = 'published' ORDER BY slug`,
      );
      assert.deepEqual(published.rows, []);

      // Re-aplicar el seed es idempotente.
      await client.query(upSql);
      const again = await client.query(
        `SELECT COUNT(*)::int AS n FROM content_pages WHERE slug IN ('terminos', 'privacidad')`,
      );
      assert.equal(again.rows[0].n, 2);
    } finally {
      await client.end();
    }

    // down de las migraciones posteriores + 0026 (seed) borra ambas filas.
    assert.ok(seedIndex >= 0, "seed legal debe existir en db/migrations");
    runDbmateDownTimes(url, migrationsAfterSeed + 1);
    let c = await connect();
    try {
      const gone = await c.query(
        `SELECT COUNT(*)::int AS n FROM content_pages WHERE slug IN ('terminos', 'privacidad')`,
      );
      assert.equal(gone.rows[0].n, 0);
    } finally {
      await c.end();
    }

    const upAgain = runDbmate("up", url);
    assert.equal(upAgain.status, 0, upAgain.stderr || upAgain.stdout);
    // Dejar el seed (0026) como última migración aplicada para probar su down guardado.
    runDbmateDownTimes(url, migrationsAfterSeed);

    // Editar una fila: down aborta y NO borra la otra.
    c = await connect();
    try {
      await c.query(`UPDATE content_pages SET title = 'Editado' WHERE slug = 'terminos'`);
    } finally {
      await c.end();
    }
    const blockedEdit = runDbmate("down", url);
    assert.notEqual(blockedEdit.status, 0, "down debe abortar si hay contenido editado");
    assert.match(`${blockedEdit.stdout}\n${blockedEdit.stderr}`, /rollback_blocked: dump y OK del dev/);
    c = await connect();
    try {
      const still = await c.query(
        `SELECT slug, title FROM content_pages WHERE slug IN ('terminos', 'privacidad') ORDER BY slug`,
      );
      assert.deepEqual(still.rows, [
        { slug: "privacidad", title: "Política de privacidad" },
        { slug: "terminos", title: "Editado" },
      ]);
      await c.query(`UPDATE content_pages SET title = 'Términos y condiciones' WHERE slug = 'terminos'`);
      const page = await c.query<{ id: string }>(
        `SELECT id FROM content_pages WHERE slug = 'terminos'`,
      );
      await c.query(
        `INSERT INTO content_page_versions (page_id, version, title, html)
         VALUES ($1, 1, 'Términos y condiciones', $2)`,
        [page.rows[0]!.id, PLACEHOLDER],
      );
    } finally {
      await c.end();
    }
    const blockedVersion = runDbmate("down", url);
    assert.notEqual(blockedVersion.status, 0, "down debe abortar si hay snapshots");
    assert.match(`${blockedVersion.stdout}\n${blockedVersion.stderr}`, /rollback_blocked: dump y OK del dev/);
    c = await connect();
    try {
      const count = await c.query(
        `SELECT COUNT(*)::int AS n FROM content_pages WHERE slug IN ('terminos', 'privacidad')`,
      );
      assert.equal(count.rows[0].n, 2, "no borra la otra página al abortar");
    } finally {
      await c.end();
    }
  } finally {
    await dropEphemeralTestDatabase(url);
  }
});
