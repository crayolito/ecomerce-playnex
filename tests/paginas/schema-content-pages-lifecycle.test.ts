import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  createEphemeralTestDatabase,
  dropEphemeralTestDatabase,
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
} from "../../scripts/pg-test-harness.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const migrationsDir = join(root, "db/migrations");
const migrationFile =
  readdirSync(migrationsDir).find((f) => /_content_pages\.sql$/.test(f)) ?? "";

async function getPool() {
  const url = resolveTestDatabaseUrl();
  assert.ok(url, "DATABASE_URL_TEST requerido");
  return openHarnessPool(url);
}

test("U-06 grants PG condicionales si los roles existen", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("PG no disponible");
    return;
  }
  const pool = await getPool();
  try {
    const roles = await pool.query<{ rolname: string }>(
      `SELECT rolname FROM pg_roles WHERE rolname = ANY($1::text[])`,
      [["playnex_app_prod", "playnex_app_qa"]],
    );
    for (const { rolname } of roles.rows) {
      const { rows } = await pool.query<{ p: string; c: string; t: string }>(
        `SELECT
           has_table_privilege($1, 'public.content_pages', 'SELECT,INSERT,UPDATE')::text AS p,
           has_table_privilege($1, 'public.content_pages', 'DELETE')::text AS c,
           has_table_privilege($1, 'public.content_page_versions', 'UPDATE')::text AS t`,
        [rolname],
      );
      assert.equal(rows[0]!.p, "true");
      assert.equal(rows[0]!.c, "false");
      assert.equal(rows[0]!.t, "false");
    }
  } finally {
    await pool.end();
  }
});

function runDbmate(cmd: string, url: string) {
  return spawnSync(process.execPath, [join(root, "scripts/dbmate.mjs"), cmd], {
    cwd: root,
    env: { ...process.env, DATABASE_URL: url, DBMATE_DATABASE_URL: url },
    encoding: "utf8",
  });
}

test("U-06 apply/down/up en base efímera sin tocar storefront_pages", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("PG no disponible");
    return;
  }
  const { url } = await createEphemeralTestDatabase("cms0025");
  try {
    const files = readdirSync(migrationsDir).filter((f) => f.endsWith(".sql")).sort();
    const idx = files.indexOf(migrationFile);
    assert.ok(idx >= 0);
    for (const _ of files.slice(idx + 1)) {
      const down = runDbmate("down", url);
      assert.equal(down.status, 0, down.stderr || down.stdout);
    }
    const downSchema = runDbmate("down", url);
    assert.equal(downSchema.status, 0, downSchema.stderr || downSchema.stdout);
    const pg = (await import("pg")).default;
    const client = new pg.Client({ connectionString: url });
    await client.connect();
    try {
      const gone = await client.query(
        `SELECT to_regclass('public.content_pages') cp,
                to_regclass('public.content_page_versions') cv,
                to_regclass('public.storefront_pages') sp`,
      );
      assert.equal(gone.rows[0].cp, null);
      assert.equal(gone.rows[0].cv, null);
      assert.ok(gone.rows[0].sp, "storefront_pages permanece intacta");
      const col = await client.query(
        `SELECT 1 FROM information_schema.columns
         WHERE table_schema='public' AND table_name='products' AND column_name='description_html'`,
      );
      assert.equal(col.rowCount, 0);
    } finally {
      await client.end();
    }
    const upAgain = runDbmate("up", url);
    assert.equal(upAgain.status, 0, upAgain.stderr || upAgain.stdout);
    const client2 = new pg.Client({ connectionString: url });
    await client2.connect();
    try {
      const back = await client2.query(
        `SELECT to_regclass('public.content_pages') cp, to_regclass('public.content_page_versions') cv`,
      );
      assert.ok(back.rows[0].cp);
      assert.ok(back.rows[0].cv);
    } finally {
      await client2.end();
    }
  } finally {
    await dropEphemeralTestDatabase(url);
  }
});
