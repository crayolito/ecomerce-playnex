import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  createPublishedPageReader,
  loadPublishedContentPage,
  queryPublishedPageRow,
} from "../../src/features/content-pages/data/published-page.ts";
import type { Queryable } from "../../src/lib/db/queryable.ts";

function fakeDb(rows: Record<string, unknown>[]) {
  const calls: { sql: string; params: unknown[] }[] = [];
  const query = async (sql: string, params?: unknown[]) => {
    calls.push({ sql, params: params ?? [] });
    return { rows };
  };
  // Patrón de fake DB usado en tests unitarios del repo (Queryable tiene overloads de pg).
  const db = { query } as unknown as Queryable;
  return { db, calls };
}

const row = (overrides: Record<string, unknown> = {}) => ({
  slug: "terminos",
  title: "Términos",
  html: "<p>Hola <b>mundo</b></p>",
  version: 2,
  published_at: new Date("2026-12-01T10:00:00.000Z"),
  ...overrides,
});

test("U-09 queryPublishedPageRow: 1 query de join publicado", async () => {
  const { db, calls } = fakeDb([row()]);
  const result = await queryPublishedPageRow(db, "terminos");
  assert.equal(calls.length, 1);
  assert.match(calls[0]!.sql, /JOIN content_page_versions/);
  assert.match(calls[0]!.sql, /published_version_id/);
  assert.match(calls[0]!.sql, /status = 'published'/);
  assert.deepEqual(calls[0]!.params, ["terminos"]);
  assert.equal(result?.slug, "terminos");
});

test("U-09 slug inválido o reservado devuelve null sin tocar DB", async () => {
  for (const bad of ["Mayus", "con-á", "", "admin", "home", "a".repeat(81), "a--b", "-a"]) {
    const { db, calls } = fakeDb([row()]);
    const loaded = await loadPublishedContentPage(db, bad);
    assert.equal(loaded, null, bad);
    const { db: db2, calls: calls2 } = fakeDb([row()]);
    const reader = createPublishedPageReader({
      db: db2,
      cacheImpl: (fn) => fn,
    });
    assert.equal(await reader(bad), null, bad);
    assert.equal(calls.length, 0);
    assert.equal(calls2.length, 0);
  }
});

test("U-09 sanitiza fila envenenada y devuelve HTML limpio", async () => {
  const { db } = fakeDb([
    row({
      html: '<p onclick="alert(1)">Hola<script>alert(2)</script><img src="https://x.test/a.png" onerror="alert(3)"></p>',
    }),
  ]);
  const result = await loadPublishedContentPage(db, "terminos");
  assert.ok(result);
  assert.equal(result.html.includes("onclick"), false);
  assert.equal(result.html.includes("<script"), false);
  assert.equal(result.html.includes("onerror"), false);
  assert.equal(result.html.includes("alert("), false);
  assert.match(result.html, /<p>Hola<img/);
  assert.match(result.html, /loading="lazy"/);
  assert.equal(result.publishedAt, "2026-12-01T10:00:00.000Z");
  assert.equal(result.version, 2);
});

test("U-09 fallo de sanitize devuelve null y loguea sin HTML", async () => {
  const logs: { level: string; event: string; fields: Record<string, unknown> }[] = [];
  const html = "x".repeat(131_073);
  const { db } = fakeDb([row({ html })]);
  const result = await loadPublishedContentPage(db, "terminos", (level, event, fields) => {
    logs.push({ level, event, fields: fields ?? {} });
  });
  assert.equal(result, null);
  assert.equal(logs.length, 1);
  assert.equal(logs[0]!.level, "error");
  assert.equal(logs[0]!.event, "content.page.render_error");
  assert.equal(logs[0]!.fields.slug, "terminos");
  assert.equal(typeof logs[0]!.fields.correlationId, "string");
  assert.equal(JSON.stringify(logs[0]!.fields).includes("xxxxxx"), false);
});

test("U-09 reader cachea por slug: cold 1 query, warm 0 queries y key/tags/TTL", async () => {
  const { db, calls } = fakeDb([row()]);
  const store = new Map<string, unknown>();
  const captures: { key: string[]; tags: string[]; revalidate: number }[] = [];
  const cacheImpl = <T,>(
    fn: () => Promise<T>,
    keyParts: string[],
    options: { tags: string[]; revalidate: number },
  ) => {
    captures.push({ key: keyParts, tags: options.tags, revalidate: options.revalidate });
    const cacheKey = JSON.stringify(keyParts);
    return async () => {
      if (store.has(cacheKey)) return store.get(cacheKey) as T;
      const value = await fn();
      store.set(cacheKey, value);
      return value;
    };
  };
  const reader = createPublishedPageReader({ db, cacheImpl });
  const cold = await reader("terminos");
  const warm = await reader("terminos");
  assert.deepEqual(cold, warm);
  assert.equal(calls.length, 1);
  assert.deepEqual(captures[0]!.key, ["content-page", "terminos"]);
  assert.deepEqual(captures[0]!.tags, ["content-pages", "content-page:terminos"]);
  assert.equal(captures[0]!.revalidate, 300);
});

test("U-09 estático: published-page importa server-only", () => {
  const source = readFileSync(
    new URL("../../src/features/content-pages/data/published-page.ts", import.meta.url),
    "utf8",
  );
  assert.match(source, /import "server-only"/);
  assert.match(source, /unstable_cache/);
  assert.doesNotMatch(source, /dangerouslySetInnerHTML/);
});
