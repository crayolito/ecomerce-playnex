/**
 * S6 — marca visible PlaynexStore: barrido de remanentes en código/tests y
 * migración 0059 sobre home (`page_versions` append-only) y plantillas activas.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import type { Pool, PoolClient } from "pg";
import {
  ensureSchemaOnce,
  openHarnessPool,
  resolveTestDatabaseUrl,
  withTestTransaction,
} from "../../scripts/pg-test-harness.mjs";
import { isHappyPathAvailable } from "../../scripts/pg-test-harness.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const OLD_BRAND = ["Play", "Nex"].join("");
const migrationPath = join(root, "db/migrations/0059_brand_playnex_db.sql");
const migrationSql = readFileSync(migrationPath, "utf8");
const upSql = migrationSql.slice(
  migrationSql.indexOf("-- migrate:up") + "-- migrate:up".length,
  migrationSql.indexOf("-- migrate:down"),
);

const hasDb = isHappyPathAvailable();
let sharedPool: Pool | null = null;

async function pool(): Promise<Pool> {
  if (!sharedPool) {
    const url = resolveTestDatabaseUrl();
    assert.ok(url);
    ensureSchemaOnce(url);
    sharedPool = await openHarnessPool(url);
  }
  return sharedPool;
}

after(async () => {
  if (sharedPool) await sharedPool.end();
});

function collectFiles(path: string, acc: string[]): void {
  const stat = statSync(path);
  if (stat.isFile()) {
    if (/\.(tsx?|mts|md)$/.test(path)) acc.push(path);
    return;
  }
  for (const entry of readdirSync(path)) {
    collectFiles(join(path, entry), acc);
  }
}

test("S6 estático: no quedan remanentes visibles de la marca vieja en la web ni tests", () => {
  const files: string[] = [];
  for (const rel of ["src", "data", "emails", "tests"]) {
    collectFiles(join(root, rel), files);
  }
  files.push(join(root, "scripts/seed-home-editable.mts"));
  const offenders = files.filter((file) =>
    readFileSync(file, "utf8").includes(OLD_BRAND),
  );
  assert.deepEqual(
    offenders.map((file) => relative(root, file)),
    [],
    "quedan archivos con la grafía vieja de la marca",
  );

  const [up, down] = migrationSql.split("-- migrate:down");
  assert.ok(up && down, "faltan marcadores migrate");
  assert.match(up, /_brand_home_published/);
  assert.match(up, /_brand_email_templates/);
  assert.match(up, /email_template_versions/);
  assert.match(down, /irreversible sin backup/i);
});

test("S6 migración 0059: home publica nueva versión con Playnex, borrador actualizado y plantilla versionada", { skip: !hasDb }, async () => {
  await withTestTransaction(await pool(), async (c) => {
    let pageId: string;
    const existing = await c.query<{ id: string }>(
      `SELECT id FROM storefront_pages WHERE slug = 'home'`,
    );
    if (existing.rows[0]) {
      pageId = existing.rows[0].id;
      // Deja el home libre de published/draft para sembrar el caso en esta TX.
      await c.query(
        `UPDATE page_versions
         SET status = 'archived'
         WHERE page_id = $1 AND status IN ('published', 'draft')`,
        [pageId],
      );
    } else {
      pageId = randomUUID();
      await c.query(
        `INSERT INTO storefront_pages (id, slug, title) VALUES ($1, 'home', 'Home')`,
        [pageId],
      );
    }

    const maxVersion = await c.query<{ max: number }>(
      `SELECT COALESCE(MAX(version), 0)::int AS max FROM page_versions WHERE page_id = $1`,
      [pageId],
    );
    const base = maxVersion.rows[0]!.max;
    const oldContent = {
      sections: [],
      footer: {
        logoAlt: `${OLD_BRAND}Store`,
        copyrightText: `© {year} ${OLD_BRAND}Store. Todos los derechos reservados.`,
      },
    };
    const publishedId = randomUUID();
    await c.query(
      `INSERT INTO page_versions
         (id, page_id, version, status, schema_version, content, created_by,
          change_kind, revision, published_at)
       VALUES ($1, $2, $3, 'published', 1, $4::jsonb, NULL, 'publish', 2, now())`,
      [publishedId, pageId, base + 1, JSON.stringify(oldContent)],
    );
    const draftId = randomUUID();
    await c.query(
      `INSERT INTO page_versions
         (id, page_id, version, status, schema_version, content, created_by,
          change_kind, revision)
       VALUES ($1, $2, $3, 'draft', 1, $4::jsonb, NULL, 'save', 1)`,
      [draftId, pageId, base + 2, JSON.stringify(oldContent)],
    );

    const eventId = "seguridad.payment_config_changed";
    const template = await seedTemplate(c, eventId, {
      subject: `${OLD_BRAND}Store aviso`,
      bodyText: `Hola ${OLD_BRAND}Store.`,
      bodyHtml: `<p>Hola ${OLD_BRAND}Store.</p>`,
    });

    await c.query(upSql);

    const oldPublished = await c.query<{ status: string }>(
      `SELECT status FROM page_versions WHERE id = $1`,
      [publishedId],
    );
    assert.equal(oldPublished.rows[0]!.status, "archived");

    const published = await c.query<{
      version: number;
      content: unknown;
      change_kind: string;
      revision: number;
    }>(
      `SELECT version, content, change_kind, revision
       FROM page_versions
       WHERE page_id = $1 AND status = 'published'`,
      [pageId],
    );
    assert.equal(published.rows.length, 1);
    assert.equal(published.rows[0]!.version, base + 3);
    assert.equal(published.rows[0]!.change_kind, "publish");
    assert.equal(published.rows[0]!.revision, 3);
    assert.match(JSON.stringify(published.rows[0]!.content), /PlaynexStore/);
    assert.equal(JSON.stringify(published.rows[0]!.content).includes(OLD_BRAND), false);

    const draft = await c.query<{
      content: unknown;
      revision: number;
      change_kind: string;
    }>(
      `SELECT content, revision, change_kind FROM page_versions WHERE id = $1`,
      [draftId],
    );
    assert.equal(draft.rows[0]!.revision, 2);
    assert.equal(draft.rows[0]!.change_kind, "save");
    assert.match(JSON.stringify(draft.rows[0]!.content), /PlaynexStore/);
    assert.equal(JSON.stringify(draft.rows[0]!.content).includes(OLD_BRAND), false);

    const updatedTemplate = await c.query<{
      subject: string;
      body_text: string;
      body_html: string;
      version: number;
    }>(
      `SELECT subject, body_text, body_html, version
       FROM email_templates WHERE key = $1`,
      [eventId],
    );
    assert.equal(updatedTemplate.rows[0]!.version, template.version + 1);
    assert.equal(updatedTemplate.rows[0]!.subject, "PlaynexStore aviso");
    assert.equal(updatedTemplate.rows[0]!.body_text, "Hola PlaynexStore.");
    assert.equal(updatedTemplate.rows[0]!.body_html, "<p>Hola PlaynexStore.</p>");

    const snapshot = await c.query<{
      subject: string;
      body_text: string;
      body_html: string;
      change_kind: string;
    }>(
      `SELECT subject, body_text, body_html, change_kind
       FROM email_template_versions
       WHERE template_key = $1 AND version = $2`,
      [eventId, template.version + 1],
    );
    assert.deepEqual(snapshot.rows[0], {
      subject: "PlaynexStore aviso",
      body_text: "Hola PlaynexStore.",
      body_html: "<p>Hola PlaynexStore.</p>",
      change_kind: "publish",
    });

    // Re-ejecutar el up es idempotente: ya no quedan apariciones de la marca vieja.
    await c.query(upSql);
    const again = await c.query<{ version: number }>(
      `SELECT version FROM email_templates WHERE key = $1`,
      [eventId],
    );
    assert.equal(again.rows[0]!.version, template.version + 1);
    const publishedCount = await c.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM page_versions WHERE page_id = $1 AND status = 'published'`,
      [pageId],
    );
    assert.equal(publishedCount.rows[0]!.n, 1);
  });
});

async function seedTemplate(
  c: PoolClient,
  eventId: string,
  content: { subject: string; bodyText: string; bodyHtml: string },
): Promise<{ version: number }> {
  const snap = await c.query<{ max: number }>(
    `SELECT COALESCE(MAX(version), 0)::int AS max
     FROM email_template_versions WHERE template_key = $1`,
    [eventId],
  );
  const current = await c.query<{ version: number }>(
    `SELECT version FROM email_templates WHERE key = $1`,
    [eventId],
  );
  const version =
    Math.max(snap.rows[0]!.max, current.rows[0]?.version ?? 0) + 1;
  await c.query(
    `INSERT INTO email_templates
       (key, event_type, subject, body_text, body_html, variables_schema,
        is_active, version, updated_by)
     VALUES ($1, $1, $2, $3, $4, '[]'::jsonb, true, $5, NULL)
     ON CONFLICT (key) DO UPDATE SET
       subject = EXCLUDED.subject,
       body_text = EXCLUDED.body_text,
       body_html = EXCLUDED.body_html,
       variables_schema = EXCLUDED.variables_schema,
       is_active = true,
       version = EXCLUDED.version,
       updated_at = now()`,
    [eventId, content.subject, content.bodyText, content.bodyHtml, version],
  );
  return { version };
}
