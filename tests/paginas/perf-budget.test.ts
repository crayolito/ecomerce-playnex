import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";
import { test } from "node:test";
import {
  listContentPages,
  readContentPageHistory,
} from "../../src/features/admin/data/content-pages.ts";
import {
  createLegalLinksReader,
  type PublishedLegalLink,
} from "../../src/features/content-pages/data/legal-links.ts";
import { loadPreviewContent } from "../../src/features/content-pages/data/public-preview.ts";
import {
  createPublishedPageReader,
  type ContentPageCacheFactory,
} from "../../src/features/content-pages/data/published-page.ts";
import type { Queryable } from "../../src/lib/db/queryable.ts";
import { PAGE_HTML_MAX_BYTES } from "../../src/lib/html/constants.ts";
import { sanitizePageHtml } from "../../src/lib/html/sanitize.ts";

function fakeCache(): ContentPageCacheFactory {
  const store = new Map<string, unknown>();
  return <T,>(
    fn: () => Promise<T>,
    keyParts: string[],
    _options: { tags: string[]; revalidate: number },
  ) => {
    const key = JSON.stringify(keyParts);
    return async () => {
      if (store.has(key)) return store.get(key) as T;
      const value = await fn();
      store.set(key, value);
      return value;
    };
  };
}

function countingDb(responder: (sql: string) => Record<string, unknown>[]) {
  let calls = 0;
  const query = async (sql: string) => {
    calls += 1;
    return { rows: responder(sql) };
  };
  return {
    db: { query } as unknown as Queryable,
    getCalls: () => calls,
    reset: () => { calls = 0; },
  };
}

test("presupuesto público: ≤3 queries en cold y 0 en warm por página", async () => {
  const fake = countingDb(() => [
    {
      slug: "noticia",
      title: "Noticia",
      html: "<p>Hola</p>",
      version: 1,
      published_at: new Date("2026-12-14T00:00:00.000Z"),
    },
  ]);
  const reader = createPublishedPageReader({ db: fake.db, cacheImpl: fakeCache() });
  const page = await reader("noticia");
  assert.ok(page);
  const cold = fake.getCalls();
  assert.ok(cold >= 1 && cold <= 3, `cold=${cold} queries`);
  await reader("noticia");
  assert.equal(fake.getCalls(), cold, "warm debe ser 0 queries extra");

  fake.reset();
  assert.equal(await reader("admin"), null, "slug reservado no consulta DB");
  assert.equal(fake.getCalls(), 0);
});

test("presupuesto legal: ≤1 query en cold y 0 en warm por instancia", async () => {
  const fake = countingDb(() => [
    { slug: "terminos", title: "Términos y condiciones" },
    { slug: "privacidad", title: "Política de privacidad" },
  ]);
  const reader = createLegalLinksReader({ db: fake.db, cacheImpl: fakeCache() });
  const links: PublishedLegalLink[] = await reader();
  assert.equal(links.length, 2);
  const cold = fake.getCalls();
  assert.ok(cold >= 1 && cold <= 1, `cold=${cold} queries`);
  await reader();
  assert.equal(fake.getCalls(), cold, "warm debe ser 0 queries extra");
});

test("presupuesto admin: listado e historial paginados a 20 con ≤2 queries", async () => {
  const fake = countingDb((sql) => {
    if (sql.includes("COUNT(*)")) return [{ total: 0 }];
    return [];
  });
  const list = await listContentPages(fake.db, { page: 1 });
  assert.equal(list.pageSize, 20);
  assert.ok(fake.getCalls() <= 2, `list=${fake.getCalls()} queries`);

  fake.reset();
  const history = await readContentPageHistory(fake.db, { id: randomUUID(), page: 1 });
  assert.equal(history.items.length, 0);
  assert.ok(fake.getCalls() <= 2, `history=${fake.getCalls()} queries`);
});

test("presupuesto preview: borrador y snapshot resuelven en 1 query cada uno", async () => {
  const id = randomUUID();
  const draft = countingDb(() => [{ title: "Borrador", html: "<p>Hola</p>" }]);
  const draftResult = await loadPreviewContent(draft.db, { id });
  assert.ok(draftResult);
  assert.equal(draftResult.isSnapshot, false);
  assert.equal(draft.getCalls(), 1);

  const snapshot = countingDb(() => [{ title: "Snapshot", html: "<p>Hola</p>", version: 2 }]);
  const snapshotResult = await loadPreviewContent(snapshot.db, { id, version: 2 });
  assert.ok(snapshotResult);
  assert.equal(snapshotResult.isSnapshot, true);
  assert.equal(snapshot.getCalls(), 1);
});

function buildPayload(): string {
  const chunk =
    '<section style="padding:8px;color:#222"><h2>Sección</h2>' +
    '<p style="font-size:16px;line-height:1.5">Texto <b>seguro</b> con <a href="https://playnexstore.com/x" target="_blank" rel="noopener noreferrer">enlace</a>.</p>' +
    '<img src="https://cdn.example/a.png" alt="x" width="200" height="100" loading="lazy" decoding="async" />' +
    "<ul><li>uno</li><li>dos</li></ul></section>";
  const fixed = sanitizePageHtml(chunk);
  assert.equal(fixed.ok, true);
  if (fixed.ok) assert.equal(fixed.html, chunk, "el chunk debe ser punto fijo del sanitizador");
  let html = "";
  while (Buffer.byteLength(html + chunk, "utf8") <= PAGE_HTML_MAX_BYTES) html += chunk;
  while (Buffer.byteLength(html, "utf8") < 128 * 1024) html += "a";
  return html;
}

function p95(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1);
  return sorted[index]!;
}

test("presupuesto sanitizador: 128 KiB p95 ≤ 100 ms (warmup + 20 iteraciones)", () => {
  const input = buildPayload();
  assert.equal(Buffer.byteLength(input, "utf8"), 128 * 1024);
  for (let i = 0; i < 3; i += 1) {
    assert.equal(sanitizePageHtml(input).ok, true);
  }
  const samples: number[] = [];
  for (let i = 0; i < 20; i += 1) {
    const start = performance.now();
    const result = sanitizePageHtml(input);
    samples.push(performance.now() - start);
    assert.equal(result.ok, true);
  }
  const measured = p95(samples);
  console.log(
    `perf-budget sanitize 128 KiB p95=${measured.toFixed(2)} ms (min=${Math.min(...samples).toFixed(2)}, max=${Math.max(...samples).toFixed(2)})`,
  );
  assert.ok(measured <= 100, `p95 ${measured.toFixed(2)} ms > 100 ms`);
});
