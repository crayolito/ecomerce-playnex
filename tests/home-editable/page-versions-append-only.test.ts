/**
 * Hardening datos — S1: page_versions append-only con transiciones controladas.
 * Estático (migración/dump) + PG real (trigger, transiciones válidas y
 * rechazadas, idempotencia sin tocar filas).
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import type { Pool, PoolClient } from "pg";
import {
  ensureSchemaOnce,
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
  withTestTransaction,
} from "../../scripts/pg-test-harness.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const migrationPath = join(
  root,
  "db/migrations/0031_hardening_datos_page_versions_append_only.sql",
);
const schemaPath = join(root, "db/schema.sql");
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

async function seedPage(c: PoolClient, slug: string): Promise<string> {
  const id = randomUUID();
  await c.query(
    `INSERT INTO storefront_pages (id, slug, title) VALUES ($1, $2, 'Test')`,
    [id, slug],
  );
  return id;
}

async function seedVersion(
  c: PoolClient,
  pageId: string,
  input: {
    version: number;
    status: "draft" | "published" | "archived";
    content?: unknown;
    publishedAt?: string | null;
    changeKind?: string;
  },
): Promise<string> {
  const id = randomUUID();
  await c.query(
    `INSERT INTO page_versions
       (id, page_id, version, status, content, published_at, change_kind)
     VALUES ($1, $2, $3, $4, $5::jsonb, $6::timestamptz, $7)`,
    [
      id,
      pageId,
      input.version,
      input.status,
      JSON.stringify(input.content ?? { sections: [] }),
      input.status === "published" ? (input.publishedAt ?? new Date().toISOString()) : null,
      input.changeKind ?? (input.status === "published" ? "publish" : "save"),
    ],
  );
  return id;
}

async function expectRejected(
  c: PoolClient,
  sql: string,
  values: unknown[],
  pattern: RegExp,
): Promise<void> {
  await c.query("SAVEPOINT sp_reject");
  try {
    await assert.rejects(() => c.query(sql, values), pattern);
  } finally {
    await c.query("ROLLBACK TO SAVEPOINT sp_reject");
  }
}

test("S1 estático: migración idempotente, trigger correcto y dump regenerado", () => {
  const sql = readFileSync(migrationPath, "utf8");
  const [up, down] = sql.split("-- migrate:down");
  assert.ok(up && down, "faltan marcadores migrate");

  assert.match(up, /CREATE OR REPLACE FUNCTION forbid_page_version_mutation\(\)/);
  assert.match(
    up,
    /DROP TRIGGER IF EXISTS trg_page_versions_append_only ON public\.page_versions/,
  );
  assert.match(
    up,
    /CREATE TRIGGER trg_page_versions_append_only\s+BEFORE UPDATE OR DELETE ON public\.page_versions\s+FOR EACH ROW EXECUTE FUNCTION forbid_page_version_mutation\(\)/,
  );
  assert.match(up, /append-only/);

  const upNoComments = up
    .split("\n")
    .filter((line) => !line.trim().startsWith("--"))
    .join("\n");
  assert.doesNotMatch(
    upNoComments,
    /\b(INSERT\s+INTO|UPDATE|DELETE\s+FROM|TRUNCATE)\s+(public\.)?page_versions\b/i,
  );

  assert.match(down, /DROP TRIGGER IF EXISTS trg_page_versions_append_only/);
  assert.match(down, /DROP FUNCTION IF EXISTS forbid_page_version_mutation\(\)/);

  const schema = readFileSync(schemaPath, "utf8");
  assert.match(schema, /CREATE FUNCTION public\.forbid_page_version_mutation\(\)/);
  assert.match(
    schema,
    /CREATE TRIGGER trg_page_versions_append_only BEFORE (DELETE OR UPDATE|UPDATE OR DELETE) ON public\.page_versions FOR EACH ROW EXECUTE FUNCTION public\.forbid_page_version_mutation\(\)/,
  );
  assert.match(schema, /\('0031'\)/);
});

test("S1 PG: DELETE y mutaciones sobre published/archived/identidad se rechazan", { skip: !hasDb }, async () => {
  const p = await pool();
  await withTestTransaction(p, async (c) => {
    const pageId = await seedPage(c, `append-only-forbidden-${randomUUID()}`);
    const otherPageId = await seedPage(c, `append-only-other-${randomUUID()}`);
    const draftId = await seedVersion(c, pageId, { version: 1, status: "draft" });
    const publishedId = await seedVersion(c, pageId, { version: 2, status: "published" });
    const archivedId = await seedVersion(c, pageId, { version: 3, status: "archived" });

    await expectRejected(
      c,
      `DELETE FROM page_versions WHERE id = $1`,
      [archivedId],
      /append-only/,
    );
    await expectRejected(
      c,
      `UPDATE page_versions SET content = '{"sections":[]}'::jsonb WHERE id = $1`,
      [publishedId],
      /append-only/,
    );
    await expectRejected(
      c,
      `UPDATE page_versions SET content = '{"sections":[]}'::jsonb WHERE id = $1`,
      [archivedId],
      /append-only/,
    );
    await expectRejected(
      c,
      `UPDATE page_versions SET status = 'published', published_at = now(), change_kind = 'publish' WHERE id = $1`,
      [archivedId],
      /append-only/,
    );
    await expectRejected(
      c,
      `UPDATE page_versions SET status = 'draft' WHERE id = $1`,
      [publishedId],
      /append-only/,
    );
    await expectRejected(
      c,
      `UPDATE page_versions SET page_id = $2 WHERE id = $1`,
      [draftId, otherPageId],
      /append-only/,
    );
    await expectRejected(
      c,
      `UPDATE page_versions SET version = version + 10 WHERE id = $1`,
      [draftId],
      /append-only/,
    );
    await expectRejected(
      c,
      `UPDATE page_versions SET schema_version = schema_version + 1 WHERE id = $1`,
      [draftId],
      /append-only/,
    );
  });
});

test("S1 PG: transiciones válidas (save draft, publish, archive) siguen funcionando", { skip: !hasDb }, async () => {
  const p = await pool();
  await withTestTransaction(p, async (c) => {
    // Draft editable: guardar contenido + revision + change_kind=save.
    const pageId = await seedPage(c, `append-only-valid-${randomUUID()}`);
    const draftId = await seedVersion(c, pageId, { version: 1, status: "draft", content: { v: 1 } });
    const saved = await c.query<{ revision: number; content: { v: number } }>(
      `UPDATE page_versions
       SET content = '{"v":2}'::jsonb, revision = revision + 1, change_kind = 'save'
       WHERE id = $1 RETURNING revision, content`,
      [draftId],
    );
    assert.equal(saved.rows[0]?.revision, 2);
    assert.deepEqual(saved.rows[0]?.content, { v: 2 });

    // draft -> published (con published_at + change_kind=publish).
    const publishPageId = await seedPage(c, `append-only-publish-${randomUUID()}`);
    const publishDraftId = await seedVersion(c, publishPageId, {
      version: 1,
      status: "draft",
    });
    const published = await c.query<{ status: string; change_kind: string }>(
      `UPDATE page_versions
       SET status = 'published', published_at = now(), change_kind = 'publish'
       WHERE id = $1 RETURNING status, change_kind`,
      [publishDraftId],
    );
    assert.equal(published.rows[0]?.status, "published");
    assert.equal(published.rows[0]?.change_kind, "publish");

    // published -> archived sin otros cambios.
    const archived = await c.query<{ status: string }>(
      `UPDATE page_versions SET status = 'archived' WHERE id = $1 RETURNING status`,
      [publishDraftId],
    );
    assert.equal(archived.rows[0]?.status, "archived");

    // draft -> archived (restore de home-write archiva el draft).
    const archivePageId = await seedPage(c, `append-only-archive-${randomUUID()}`);
    const archiveDraftId = await seedVersion(c, archivePageId, { version: 1, status: "draft" });
    const draftArchived = await c.query<{ status: string }>(
      `UPDATE page_versions SET status = 'archived' WHERE id = $1 RETURNING status`,
      [archiveDraftId],
    );
    assert.equal(draftArchived.rows[0]?.status, "archived");

    // draft -> published sin change_kind=publish se rechaza.
    const badPageId = await seedPage(c, `append-only-badpublish-${randomUUID()}`);
    const badDraftId = await seedVersion(c, badPageId, { version: 1, status: "draft" });
    await expectRejected(
      c,
      `UPDATE page_versions SET status = 'published', published_at = now(), change_kind = 'save' WHERE id = $1`,
      [badDraftId],
      /append-only/,
    );
  });
});

test("S1 PG: reaplicar la migración es idempotente y no modifica filas existentes", { skip: !hasDb }, async () => {
  const p = await pool();
  const sql = readFileSync(migrationPath, "utf8");
  const up = sql.slice(sql.indexOf("-- migrate:up") + "-- migrate:up".length, sql.indexOf("-- migrate:down"));

  await withTestTransaction(p, async (c) => {
    const pageId = await seedPage(c, `append-only-idem-${randomUUID()}`);
    await seedVersion(c, pageId, { version: 1, status: "draft", content: { keep: true } });
    await seedVersion(c, pageId, { version: 2, status: "published", content: { keep: 2 } });
    await seedVersion(c, pageId, { version: 3, status: "archived", content: { keep: 3 } });

    const snapshot = async () =>
      (
        await c.query<{ n: number; h: string }>(
          `SELECT count(*)::int AS n,
                  md5(coalesce(string_agg(id::text || status || content::text, '|' ORDER BY id), '')) AS h
           FROM page_versions`,
        )
      ).rows[0];

    const before = await snapshot();
    await c.query(up); // DDL idempotente dentro de la TX
    const after = await snapshot();
    assert.deepEqual(after, before);
    assert.ok((before?.n ?? 0) >= 3);
  });
});

test.after(async () => {
  if (sharedPool) await sharedPool.end();
});
