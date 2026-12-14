import assert from "node:assert/strict";
import { test } from "node:test";
import {
  auditMeta, contentPageStatusLabel, listContentPages, readContentPage, readContentPageHistory,
} from "../../src/features/admin/data/content-pages.ts";
import type { Queryable } from "../../src/lib/db/queryable.ts";

type Call = { sql: string; params: unknown[] };
function fakeDb(handler: (sql: string, calls: Call[]) => { rows: Record<string, unknown>[]; rowCount?: number }) {
  const calls: Call[] = [];
  const query = async (sql: string, params?: unknown[]) => {
    calls.push({ sql, params: params ?? [] });
    const result = handler(sql, calls);
    return { rows: result.rows, rowCount: result.rowCount ?? result.rows.length };
  };
  return { db: { query } as unknown as Queryable, calls };
}

test("U-12 statusLabel por combinación status/version/publicada", () => {
  assert.equal(contentPageStatusLabel("draft", 3, null), "Borrador");
  assert.equal(contentPageStatusLabel("published", 3, 3), "Publicada");
  assert.equal(contentPageStatusLabel("published", 4, 3), "Cambios sin publicar");
  assert.equal(contentPageStatusLabel("published", 1, null), "Cambios sin publicar");
});

test("U-12 auditMeta calcula sha256/bytes y nunca incluye HTML", () => {
  const src = { slug: "terminos", title: "Título", status: "published" as const, version: 2, publishedVersion: 2 };
  const meta = auditMeta(src, "<p>Hola</p>");
  assert.equal(meta.htmlBytes, 11);
  assert.equal(meta.htmlSha256, "f5352fba7d3c3b36a43ab2ea7488d6237f499232958ccef8902da302792f452a");
  assert.equal(meta.htmlSha256, auditMeta(meta, "<p>Hola</p>").htmlSha256);
  assert.equal(JSON.stringify(meta).includes("Hola"), false);
});

test("U-12 list/read/history: queries, paginación y sin html en list/history", async () => {
  const list = fakeDb((sql) =>
    /COUNT/.test(sql)
      ? { rows: [{ total: 1 }] }
      : { rows: [{ id: "id", slug: "s", title: "T", status: "draft", version: 1,
          published_version: null, created_at: new Date(0), updated_at: new Date(0) }] },
  );
  const out = await listContentPages(list.db, { page: 2 });
  assert.equal(list.calls.length, 2);
  assert.match(list.calls[1]!.sql, /LIMIT \$1 OFFSET \$2/);
  assert.deepEqual(list.calls[1]!.params, [20, 20]);
  assert.equal(out.pageSize, 20);
  assert.equal(out.page, 2);
  assert.equal(out.items[0]!.statusLabel, "Borrador");

  const hist = fakeDb((sql) => (/COUNT/.test(sql) ? { rows: [{ total: 0 }] } : { rows: [] }));
  await readContentPageHistory(hist.db, { id: "id", page: 1 });
  assert.equal(hist.calls.length, 2);
  assert.doesNotMatch(hist.calls[1]!.sql.replace(/octet_length\(html\)/g, ""), /\bhtml\b/);

  const read = fakeDb(() => ({ rows: [{
    id: "id", slug: "s", title: "T", html: "<p>x</p>", status: "draft", version: 1,
    bytes: 8, has_snapshot: false, published_version: null, published_at: null,
    created_at: new Date(0), updated_at: new Date(0),
  }] }));
  const editor = await readContentPage(read.db, { id: "id" });
  assert.equal(editor?.html, "<p>x</p>");
  assert.equal(editor?.slugLocked, false);
  assert.equal(read.calls.length, 1);
});
