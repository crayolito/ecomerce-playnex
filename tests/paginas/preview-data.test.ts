import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  loadPreviewContent,
  renderPreviewHtml,
} from "../../src/features/content-pages/data/public-preview.ts";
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

const UUID = "11111111-1111-1111-1111-111111111111";

test("U-11 fechas inválidas o versión inválida → null sin query", async () => {
  for (const input of [
    { id: "no-uuid" },
    { id: "" },
    { id: UUID, version: 0 },
    { id: UUID, version: -1 },
    { id: UUID, version: 1.5 },
    { id: UUID, version: Number.NaN },
  ]) {
    const { db, calls } = fakeDb([]);
    assert.equal(await loadPreviewContent(db, input), null);
    assert.equal(calls.length, 0);
  }
});

test("U-11 DB fake: 1 query para borrador y 1 para snapshot", async () => {
  const draft = fakeDb([{ title: "Borrador", html: "<p>Hola</p>" }]);
  const content = await loadPreviewContent(draft.db, { id: UUID });
  assert.equal(draft.calls.length, 1);
  assert.match(draft.calls[0]!.sql, /FROM content_pages WHERE id = \$1/);
  assert.deepEqual(draft.calls[0]!.params, [UUID]);
  assert.deepEqual(content, {
    title: "Borrador",
    html: "<p>Hola</p>",
    version: null,
    isSnapshot: false,
  });

  const snapshot = fakeDb([
    { title: "Versión", html: "<p onclick=\"x\">Hola<script>alert(1)</script></p>", version: 3 },
  ]);
  const snap = await loadPreviewContent(snapshot.db, { id: UUID, version: 3 });
  assert.equal(snapshot.calls.length, 1);
  assert.match(snapshot.calls[0]!.sql, /FROM content_page_versions/);
  assert.match(snapshot.calls[0]!.sql, /WHERE page_id = \$1 AND version = \$2/);
  assert.deepEqual(snapshot.calls[0]!.params, [UUID, 3]);
  assert.equal(snap?.isSnapshot, true);
  assert.equal(snap?.version, 3);
  assert.equal(snap?.html.includes("onclick"), false);
  assert.equal(snap?.html.includes("script"), false);
});

test("U-11 fallo de sanitize → null y log sin HTML", async () => {
  const logs: { level: string; event: string; fields: Record<string, unknown> }[] = [];
  const logger: typeof import("../../src/lib/log/app-log.ts").logEvent = (level, event, fields) => {
    logs.push({ level, event, fields: fields ?? {} });
  };
  const { db } = fakeDb([{ title: "T", html: "x".repeat(131_073) }]);
  const result = await loadPreviewContent(db, { id: UUID }, logger);
  assert.equal(result, null);
  assert.equal(logs.length, 1);
  assert.equal(logs[0]!.event, "content.preview.render_error");
  assert.equal(logs[0]!.fields.id, UUID);
  assert.equal(typeof logs[0]!.fields.correlationId, "string");
  assert.equal(JSON.stringify(logs[0]!.fields).includes("xxxx"), false);

  const direct = renderPreviewHtml("x".repeat(131_073), logger);
  assert.equal(direct, null);
  assert.equal(logs.length, 2);
  assert.equal(logs[1]!.event, "content.preview.render_error");
  assert.equal(renderPreviewHtml("<p>ok</p>", logger), "<p>ok</p>");
});

test("U-11 PG real: borrador, snapshot propia, ajena, inexistente y fila envenenada", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("PG no disponible");
    return;
  }
  const url = resolveTestDatabaseUrl();
  assert.ok(url);
  const pool = await openHarnessPool(url);
  try {
    await withTestTransaction(pool, async (client) => {
      const pages = await client.query<{ id: string; slug: string }>(
        `SELECT id, slug FROM content_pages WHERE slug IN ('terminos', 'privacidad')`,
      );
      const bySlug = new Map(pages.rows.map((r) => [r.slug, r.id]));
      const terminosId = bySlug.get("terminos");
      const privacidadId = bySlug.get("privacidad");
      assert.ok(terminosId && privacidadId);

      const draft = await loadPreviewContent(client, { id: terminosId });
      assert.equal(draft?.isSnapshot, false);
      assert.equal(draft?.version, null);
      assert.equal(draft?.title, "Términos y condiciones");

      await client.query(
        `INSERT INTO content_page_versions (page_id, version, title, html)
         VALUES ($1, 1, 'Snapshot T', '<p>Snapshot <b>uno</b></p>')`,
        [terminosId],
      );
      const snap = await loadPreviewContent(client, { id: terminosId, version: 1 });
      assert.deepEqual(snap, {
        title: "Snapshot T",
        html: "<p>Snapshot <b>uno</b></p>",
        version: 1,
        isSnapshot: true,
      });

      await client.query(
        `INSERT INTO content_page_versions (page_id, version, title, html)
         VALUES ($1, 2, 'Snapshot P', '<p>Ajeno</p>')`,
        [privacidadId],
      );
      assert.equal(await loadPreviewContent(client, { id: terminosId, version: 2 }), null);
      assert.equal(await loadPreviewContent(client, { id: terminosId, version: 99 }), null);

      await client.query(
        `UPDATE content_pages SET html = $1 WHERE id = $2`,
        [
          '<p onclick="alert(1)">Hola<script>alert(2)</script><img src="x" onerror="alert(3)"></p>',
          terminosId,
        ],
      );
      const poisoned = await loadPreviewContent(client, { id: terminosId });
      assert.ok(poisoned);
      assert.equal(poisoned.html.includes("onclick"), false);
      assert.equal(poisoned.html.includes("<script"), false);
      assert.equal(poisoned.html.includes("onerror"), false);
      assert.equal(poisoned.html.includes("alert("), false);
      assert.equal(poisoned.html.includes("<img"), false);
    });
  } finally {
    await pool.end();
  }
});

test("U-11 estático: public-preview server-only, sin cache ni sink", () => {
  const source = readFileSync(
    new URL("../../src/features/content-pages/data/public-preview.ts", import.meta.url),
    "utf8",
  );
  assert.match(source, /import "server-only"/);
  assert.doesNotMatch(source, /unstable_cache|next\/cache/);
  assert.doesNotMatch(source, /dangerouslySetInnerHTML/);
  assert.match(source, /export function renderPreviewHtml/);
});
