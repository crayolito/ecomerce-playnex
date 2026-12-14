import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  LEGAL_LINKS_QUERY,
  createLegalLinksReader,
  loadPublishedLegalLinks,
  queryPublishedLegalLinks,
  type PublishedLegalLink,
} from "../../src/features/content-pages/data/legal-links.ts";
import {
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
  withTestTransaction,
} from "../../scripts/pg-test-harness.mjs";
import type { Queryable } from "../../src/lib/db/queryable.ts";

function fakeDb(rows: Record<string, unknown>[]) {
  const calls: { sql: string; params?: unknown[] }[] = [];
  const query = async (sql: string, params?: unknown[]) => {
    calls.push({ sql, params });
    return { rows };
  };
  return { db: { query } as unknown as Queryable, calls };
}

function fakeCache() {
  const store = new Map<string, unknown>();
  const calls: { key: string[]; tags: string[]; revalidate: number }[] = [];
  let runs = 0;
  const cacheImpl = <T,>(
    fn: () => Promise<T>,
    keyParts: string[],
    options: { tags: string[]; revalidate: number },
  ) => {
    calls.push({ key: keyParts, tags: options.tags, revalidate: options.revalidate });
    const key = JSON.stringify(keyParts);
    return async () => {
      if (store.has(key)) return store.get(key) as T;
      runs += 1;
      const value = await fn();
      store.set(key, value);
      return value;
    };
  };
  return { cacheImpl, calls, getRuns: () => runs };
}

test("U-10 query exacta y DTO fijo independiente del título", async () => {
  const { db, calls } = fakeDb([
    { slug: "privacidad", title: "Título admin raro" },
    { slug: "terminos", title: "Otro título" },
    { slug: "otra", title: "Ignorada" },
  ]);
  const links = await queryPublishedLegalLinks(db);
  assert.equal(calls.length, 1);
  assert.equal(calls[0]!.sql, LEGAL_LINKS_QUERY);
  assert.equal(
    LEGAL_LINKS_QUERY,
    "SELECT slug, title FROM content_pages WHERE slug IN ('terminos','privacidad') AND status='published' ORDER BY slug",
  );
  assert.deepEqual(calls[0]!.params, undefined);
  assert.deepEqual(links, [
    { slug: "privacidad", label: "Privacidad", href: "/privacidad" },
    { slug: "terminos", label: "Términos", href: "/terminos" },
  ]);
  for (const link of links) {
    assert.deepEqual(Object.keys(link), ["slug", "label", "href"]);
    assert.equal(String(link.href).includes("#"), false);
    assert.match(link.href, /^\/[a-z]+$/);
  }
});

test("U-10 PG real: 0/1/2 publicadas, orden slug y sin `#`", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("PG no disponible");
    return;
  }
  const url = resolveTestDatabaseUrl();
  assert.ok(url);
  const pool = await openHarnessPool(url);
  try {
    await withTestTransaction(pool, async (client) => {
      const draft = await queryPublishedLegalLinks(client);
      assert.deepEqual(draft, []);

      const terminos = await client.query<{ id: string }>(
        `SELECT id FROM content_pages WHERE slug = 'terminos'`,
      );
      const pageId = terminos.rows[0]!.id;
      const version = await client.query<{ id: string }>(
        `INSERT INTO content_page_versions (page_id, version, title, html)
         VALUES ($1, 1, 'Términos', '<p>Contenido</p>') RETURNING id`,
        [pageId],
      );
      await client.query(
        `UPDATE content_pages SET status = 'published', published_version_id = $1 WHERE id = $2`,
        [version.rows[0]!.id, pageId],
      );
      assert.deepEqual(await queryPublishedLegalLinks(client), [
        { slug: "terminos", label: "Términos", href: "/terminos" },
      ]);

      const privacidad = await client.query<{ id: string }>(
        `SELECT id FROM content_pages WHERE slug = 'privacidad'`,
      );
      const privId = privacidad.rows[0]!.id;
      const privVersion = await client.query<{ id: string }>(
        `INSERT INTO content_page_versions (page_id, version, title, html)
         VALUES ($1, 1, 'Privacidad', '<p>Contenido</p>') RETURNING id`,
        [privId],
      );
      await client.query(
        `UPDATE content_pages SET status = 'published', published_version_id = $1 WHERE id = $2`,
        [privVersion.rows[0]!.id, privId],
      );
      const both = await queryPublishedLegalLinks(client);
      assert.deepEqual(
        both.map((l) => l.slug),
        ["privacidad", "terminos"],
      );
      assert.deepEqual(both, [
        { slug: "privacidad", label: "Privacidad", href: "/privacidad" },
        { slug: "terminos", label: "Términos", href: "/terminos" },
      ]);
      assert.equal(both.every((l) => !String(l.href).includes("#")), true);
    });
  } finally {
    await pool.end();
  }
});

test("U-10 fallo de lectura → [] + log correlationId sin HTML, y reintenta", async () => {
  const logs: { level: string; event: string; fields: Record<string, unknown> }[] = [];
  let calls = 0;
  const query = async (): Promise<PublishedLegalLink[]> => {
    calls += 1;
    throw new Error("db caida <script>no-html</script>");
  };
  const logger: typeof import("../../src/lib/log/app-log.ts").logEvent = (level, event, fields) => {
    logs.push({ level, event, fields: fields ?? {} });
  };
  const first = await loadPublishedLegalLinks({ query, logger });
  const second = await loadPublishedLegalLinks({ query, logger });
  assert.deepEqual(first, []);
  assert.deepEqual(second, []);
  assert.equal(calls, 2, "el fallo no se cachea: reintenta");
  assert.equal(logs.length, 2);
  assert.equal(logs[0]!.event, "content.legal_links.error");
  assert.equal(logs[0]!.level, "error");
  assert.equal(typeof logs[0]!.fields.correlationId, "string");
  assert.equal(JSON.stringify(logs[0]!.fields).includes("<script"), false);
});

test("U-10 reader con cache fake: 1 miss/0 hit, key/tags/TTL y fallo no cacheado", async () => {
  const { db, calls } = fakeDb([{ slug: "terminos", title: "Términos" }]);
  const cache = fakeCache();
  const reader = createLegalLinksReader({ db, cacheImpl: cache.cacheImpl });
  const first = await reader();
  const second = await reader();
  assert.deepEqual(first, [{ slug: "terminos", label: "Términos", href: "/terminos" }]);
  assert.deepEqual(second, first);
  assert.equal(calls.length, 1);
  assert.equal(cache.getRuns(), 1);
  assert.deepEqual(cache.calls[0]!.key, ["content-legal-links"]);
  assert.deepEqual(cache.calls[0]!.tags, ["content-pages"]);
  assert.equal(cache.calls[0]!.revalidate, 300);

  let attempts = 0;
  const failingDb = {
    query: async () => {
      attempts += 1;
      throw new Error("boom");
    },
  } as unknown as Queryable;
  const logs: string[] = [];
  const failingCache = fakeCache();
  const failingReader = createLegalLinksReader({
    db: failingDb,
    cacheImpl: failingCache.cacheImpl,
    logger: (_level, event) => logs.push(event),
  });
  assert.deepEqual(await failingReader(), []);
  assert.deepEqual(await failingReader(), []);
  assert.equal(attempts, 2, "el fallo no queda cacheado");
  assert.equal(failingCache.getRuns(), 2);
  assert.deepEqual(logs, ["content.legal_links.error", "content.legal_links.error"]);
});

test("U-10 estático: legal-links es server-only y no usa sinks", () => {
  const source = readFileSync(
    new URL("../../src/features/content-pages/data/legal-links.ts", import.meta.url),
    "utf8",
  );
  assert.match(source, /import "server-only"/);
  assert.match(source, /unstable_cache/);
  assert.doesNotMatch(source, /dangerouslySetInnerHTML/);
});
