import assert from "node:assert/strict";
import { after, test } from "node:test";
import type { Pool, PoolClient } from "pg";
import {
  ensureSchemaOnce,
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
  withTestTransaction,
} from "../../scripts/pg-test-harness.mjs";
import {
  createLegalLinksReader,
  loadPublishedLegalLinks,
  queryPublishedLegalLinks,
  type PublishedLegalLink,
} from "../../src/features/content-pages/data/legal-links.ts";
import type { Queryable } from "../../src/lib/db/queryable.ts";
import type { logEvent } from "../../src/lib/log/app-log.ts";

let sharedPool: Pool | null = null;
let schemaReady = false;

async function testPool(): Promise<Pool> {
  if (sharedPool) return sharedPool;
  const raw = resolveTestDatabaseUrl();
  assert.ok(raw);
  const url = new URL(raw);
  if (!url.searchParams.has("sslmode")) url.searchParams.set("sslmode", "disable");
  if (!schemaReady) {
    ensureSchemaOnce(url.toString());
    schemaReady = true;
  }
  sharedPool = (await openHarnessPool(url.toString())) as Pool;
  return sharedPool;
}

after(async () => {
  await sharedPool?.end();
});

async function ensureLegalDrafts(c: PoolClient): Promise<Record<"terminos" | "privacidad", string>> {
  await c.query(
    `INSERT INTO content_pages (slug, title, html, status)
     VALUES ('terminos', 'Términos y condiciones', '<p>Contenido pendiente de aprobación legal.</p>', 'draft'),
            ('privacidad', 'Política de privacidad', '<p>Contenido pendiente de aprobación legal.</p>', 'draft')
     ON CONFLICT (slug) DO NOTHING`,
  );
  await c.query(
    `UPDATE content_pages SET status = 'draft', published_version_id = NULL
     WHERE slug IN ('terminos', 'privacidad')`,
  );
  const rows = await c.query<{ id: string; slug: string }>(
    `SELECT id, slug FROM content_pages WHERE slug IN ('terminos', 'privacidad')`,
  );
  const map = Object.fromEntries(rows.rows.map((row) => [row.slug, row.id])) as Record<"terminos" | "privacidad", string>;
  assert.ok(map.terminos && map.privacidad);
  return map;
}

async function publishSeed(c: PoolClient, pageId: string, title: string): Promise<void> {
  const next = await c.query<{ next: number }>(
    `SELECT COALESCE(max(version), 0) + 1 AS next FROM content_page_versions WHERE page_id = $1`,
    [pageId],
  );
  const version = next.rows[0]!.next;
  const snap = await c.query<{ id: string }>(
    `INSERT INTO content_page_versions (page_id, version, title, html)
     VALUES ($1, $2, $3, '<p>Publicado</p>') RETURNING id`,
    [pageId, version, title],
  );
  await c.query(
    `UPDATE content_pages SET status = 'published', published_version_id = $1 WHERE id = $2`,
    [snap.rows[0]!.id, pageId],
  );
}

test("U-23/AC-PG-13/14 PG real: seeds draft → [], publicar una/ambas, orden slug y sin #", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("PG no disponible");
    return;
  }
  await withTestTransaction(await testPool(), async (c) => {
    const ids = await ensureLegalDrafts(c);
    const db = c as unknown as Queryable;
    assert.deepEqual(await queryPublishedLegalLinks(db), [], "seeds en draft no aparecen");

    await publishSeed(c, ids.terminos, "Términos y condiciones");
    assert.deepEqual(await queryPublishedLegalLinks(db), [
      { slug: "terminos", label: "Términos", href: "/terminos" },
    ]);

    await publishSeed(c, ids.privacidad, "Política de privacidad");
    const both = await queryPublishedLegalLinks(db);
    assert.deepEqual(both, [
      { slug: "privacidad", label: "Privacidad", href: "/privacidad" },
      { slug: "terminos", label: "Términos", href: "/terminos" },
    ]);
    for (const link of both) {
      assert.deepEqual(Object.keys(link).sort(), ["href", "label", "slug"]);
      assert.equal(link.href.includes("#"), false);
      assert.match(link.href, /^\/[a-z]+$/);
    }
  });
});

test("U-23/AC-PG-13 fallo simulado: [] + log correlationId y el fallo no se cachea", async () => {
  const logs: Array<{ level: string; event: string; fields: Record<string, unknown> }> = [];
  const logger = ((level: string, event: string, fields: Record<string, unknown> = {}) => {
    logs.push({ level, event, fields });
  }) as unknown as typeof logEvent;

  let runs = 0;
  const store = new Map<string, unknown>();
  const cacheImpl = <T,>(fn: () => Promise<T>, keyParts: string[]) => {
    const key = JSON.stringify(keyParts);
    return async () => {
      if (store.has(key)) return store.get(key) as T;
      runs += 1;
      const value = await fn();
      store.set(key, value);
      return value;
    };
  };
  let queries = 0;
  const failingDb = {
    query: async (): Promise<{ rows: unknown[] }> => {
      queries += 1;
      throw new Error("db caida <script>no-html</script>");
    },
  } as unknown as Queryable;
  const reader = createLegalLinksReader({ db: failingDb, cacheImpl, logger });
  assert.deepEqual(await reader(), [] satisfies PublishedLegalLink[]);
  assert.deepEqual(await reader(), []);
  assert.equal(queries, 2, "el fallo no se cachea: reintenta en cada request");
  assert.equal(runs, 2);
  assert.equal(logs.length, 2);
  assert.ok(logs.every((entry) => entry.level === "error" && entry.event === "content.legal_links.error"));
  assert.ok(logs.every((entry) => typeof entry.fields.correlationId === "string"));
  assert.equal(JSON.stringify(logs).includes("<script"), false);
});
