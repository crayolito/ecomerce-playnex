import assert from "node:assert/strict";
import { test } from "node:test";
import {
  contentPageInvalidationPlan,
  invalidateContentPageCache,
  safeInvalidateContentPageCache,
} from "../../src/features/content-pages/data/cache.ts";

test("U-09 plan de invalidación: tags, expire 0 y paths esperados", () => {
  const plan = contentPageInvalidationPlan({ slug: "terminos", pageId: "page-1" });
  assert.deepEqual(plan.tags, ["content-pages", "content-page:terminos"]);
  assert.deepEqual(plan.paths, ["/terminos", "/admin/paginas", "/admin/paginas/page-1"]);
});

test("U-09 invalidateContentPageCache llama revalidateTag con expire 0 y revalidatePath", () => {
  const tags: { tag: string; profile: { expire: number } }[] = [];
  const paths: string[] = [];
  invalidateContentPageCache(
    { slug: "privacidad", pageId: "p-9" },
    {
      revalidateTag: (tag, profile) => tags.push({ tag, profile }),
      revalidatePath: (path) => paths.push(path),
    },
  );
  assert.deepEqual(tags, [
    { tag: "content-pages", profile: { expire: 0 } },
    { tag: "content-page:privacidad", profile: { expire: 0 } },
  ]);
  assert.deepEqual(paths, ["/privacidad", "/admin/paginas", "/admin/paginas/p-9"]);
});

test("U-09 error de invalidación se loguea con correlationId y no propaga", () => {
  const logs: { level: string; event: string; fields: Record<string, unknown> }[] = [];
  assert.doesNotThrow(() =>
    safeInvalidateContentPageCache(
      { slug: "terminos", pageId: "p-1" },
      {
        revalidateTag: () => {
          throw new Error("cache caida");
        },
        revalidatePath: () => {},
        log: (level, event, fields) => logs.push({ level, event, fields: fields ?? {} }),
      },
    ),
  );
  assert.equal(logs.length, 1);
  assert.equal(logs[0]!.level, "error");
  assert.equal(logs[0]!.event, "content.cache.invalidation_error");
  assert.equal(logs[0]!.fields.slug, "terminos");
  assert.equal(logs[0]!.fields.pageId, "p-1");
  assert.equal(typeof logs[0]!.fields.correlationId, "string");
  assert.equal(logs[0]!.fields.action, "content.cache.invalidate");
  assert.equal(JSON.stringify(logs[0]!.fields).includes("<"), false);
});

test("U-09 safeInvalidate no loguea cuando la invalidación es exitosa", () => {
  const logs: unknown[] = [];
  safeInvalidateContentPageCache(
    { slug: "terminos", pageId: "p-1" },
    {
      revalidateTag: () => {},
      revalidatePath: () => {},
      log: (...args) => logs.push(args),
    },
  );
  assert.equal(logs.length, 0);
});
