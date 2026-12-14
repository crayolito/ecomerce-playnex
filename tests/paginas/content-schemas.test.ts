import assert from "node:assert/strict";
import { test } from "node:test";
import { BusinessError } from "../../src/lib/errors/problem.ts";
import { CONTENT_HTML_TOO_LARGE, VALIDATION_FAILED } from "../../src/lib/errors/codes.ts";
import {
  PAGE_HTML_MAX_BYTES,
  PRODUCT_DESCRIPTION_HTML_MAX_BYTES,
} from "../../src/lib/html/constants.ts";
import {
  assertHtmlBytesWithinLimit,
  createContentPageSchema,
  listContentPagesSchema,
  publishContentPageSchema,
  readContentPageHistorySchema,
  readContentPageSchema,
  restoreContentPageVersionSchema,
  saveContentPageDraftSchema,
  signContentImageUploadSchema,
  unpublishContentPageSchema,
} from "../../src/features/admin/data/content-pages-schemas.ts";

const ID = "11111111-1111-4111-8111-111111111111";
const SLUG = "terminos-y-condiciones";

test("U-12 schemas son strictObject y rechazan mass assignment", () => {
  const forbidden = [
    { status: "published" },
    { version: 9 },
    { publishedVersionId: ID },
    { createdBy: ID },
    { updatedBy: ID },
    { description: "<b>x</b>" },
    { extra: true },
  ];
  const base = [
    [createContentPageSchema, { title: "Título", slug: SLUG }],
    [saveContentPageDraftSchema, { id: ID, title: "Título", html: "<p>x</p>", expectedVersion: 1 }],
    [publishContentPageSchema, { id: ID, expectedVersion: 1 }],
    [unpublishContentPageSchema, { id: ID, expectedVersion: 1 }],
    [restoreContentPageVersionSchema, { id: ID, version: 1, expectedVersion: 2 }],
    [readContentPageSchema, { id: ID }],
    [readContentPageHistorySchema, { id: ID }],
    [listContentPagesSchema, {}],
    [signContentImageUploadSchema, {}],
  ] as const;

  for (const [schema, input] of base) {
    assert.equal(schema.safeParse(input).success, true, JSON.stringify(input));
    for (const extra of forbidden) {
      const key = Object.keys(extra)[0]!;
      if (key in input) continue; // restore recibe `version` legítimamente como snapshot objetivo
      const parsed = schema.safeParse({ ...input, ...extra });
      assert.equal(parsed.success, false, `${JSON.stringify(input)} + ${key}`);
    }
  }
});

test("U-12 title trim 1..200 y rechaza vacío o 201", () => {
  for (const ok of ["a", "  a  ", "x".repeat(200)]) {
    const parsed = createContentPageSchema.safeParse({ title: ok, slug: SLUG });
    assert.equal(parsed.success, true, `${ok.length}`);
    if (parsed.success) assert.equal(parsed.data.title.length <= 200, true);
  }
  for (const bad of ["", "   ", "x".repeat(201), 123]) {
    const parsed = createContentPageSchema.safeParse({ title: bad, slug: SLUG });
    assert.equal(parsed.success, false, String(bad).slice(0, 10));
  }
});

test("U-12 slug sin normalizar: mayúscula, acento, 80/81 e inválidos fallan en fields.slug", () => {
  const valid = "a".repeat(80);
  assert.equal(createContentPageSchema.safeParse({ title: "T", slug: valid }).success, true);
  for (const bad of ["Mayuscula", "con-acento-á", "a".repeat(81), "a--b", "-a", "a-", "", "con espacio"]) {
    const parsed = createContentPageSchema.safeParse({ title: "T", slug: bad });
    assert.equal(parsed.success, false, bad);
    if (!parsed.success) {
      assert.deepEqual(parsed.error.issues.map((issue) => issue.path.join(".")), ["slug"]);
    }
  }
});

test("U-12 expectedVersion/version/page/id estrictos", () => {
  for (const bad of [0, -1, 1.5, "1"]) {
    assert.equal(publishContentPageSchema.safeParse({ id: ID, expectedVersion: bad }).success, false);
  }
  assert.equal(publishContentPageSchema.safeParse({ id: ID, expectedVersion: 1, restoredFromVersion: 0 }).success, false);
  assert.equal(readContentPageSchema.safeParse({ id: "no-uuid" }).success, false);
  assert.equal(signContentImageUploadSchema.safeParse({ pageId: "no-uuid" }).success, false);
  assert.deepEqual(listContentPagesSchema.parse({}), { page: 1 });
  assert.equal(listContentPagesSchema.safeParse({ page: 0 }).success, false);
  assert.equal(listContentPagesSchema.safeParse({ page: 501 }).success, false);
  assert.deepEqual(readContentPageHistorySchema.parse({ id: ID }), { id: ID, page: 1 });
});

test("U-12 assertHtmlBytesWithinLimit: bordes exactos de bytes UTF-8", () => {
  const limit = 10;
  assert.doesNotThrow(() => assertHtmlBytesWithinLimit({ html: "a".repeat(limit) }, "html", limit));
  assert.throws(
    () => assertHtmlBytesWithinLimit({ html: "a".repeat(limit + 1) }, "html", limit),
    (error: unknown) => error instanceof BusinessError && error.code === CONTENT_HTML_TOO_LARGE,
  );
  // Multibyte: 4 bytes por emoji.
  assert.doesNotThrow(() => assertHtmlBytesWithinLimit({ html: "😀".repeat(2) }, "html", 8));
  assert.throws(
    () => assertHtmlBytesWithinLimit({ html: "😀".repeat(2) + "a" }, "html", 8),
    (error: unknown) => error instanceof BusinessError && error.code === CONTENT_HTML_TOO_LARGE,
  );
  // Defaults: página 131.072/131.073 y descripción 20.480/20.481.
  assert.doesNotThrow(() => assertHtmlBytesWithinLimit({ html: "x".repeat(PAGE_HTML_MAX_BYTES) }, "html"));
  assert.throws(
    () => assertHtmlBytesWithinLimit({ html: "x".repeat(PAGE_HTML_MAX_BYTES + 1) }, "html"),
    (error: unknown) => error instanceof BusinessError && error.code === CONTENT_HTML_TOO_LARGE,
  );
  assert.doesNotThrow(() =>
    assertHtmlBytesWithinLimit({ html: "x".repeat(PRODUCT_DESCRIPTION_HTML_MAX_BYTES) }, "html", PRODUCT_DESCRIPTION_HTML_MAX_BYTES),
  );
  assert.throws(
    () => assertHtmlBytesWithinLimit({ html: "x".repeat(PRODUCT_DESCRIPTION_HTML_MAX_BYTES + 1) }, "html", PRODUCT_DESCRIPTION_HTML_MAX_BYTES),
    (error: unknown) => error instanceof BusinessError && error.code === CONTENT_HTML_TOO_LARGE,
  );
  // Inputs no-string los resuelve Zod, no el precheck.
  assert.doesNotThrow(() => assertHtmlBytesWithinLimit(null, "html"));
  assert.doesNotThrow(() => assertHtmlBytesWithinLimit("x", "html"));
  assert.doesNotThrow(() => assertHtmlBytesWithinLimit({ html: 123 }, "html", limit));
});

test("U-12 precheck conserva el código exacto y no cambia a VALIDATION_FAILED", () => {
  assert.notEqual(CONTENT_HTML_TOO_LARGE, VALIDATION_FAILED);
  const schema = saveContentPageDraftSchema.safeParse({
    id: ID,
    title: "T",
    html: "x".repeat(PAGE_HTML_MAX_BYTES + 1),
    expectedVersion: 1,
  });
  // Zod no limita bytes del HTML: el rechazo por tamaño lo da el precheck.
  assert.equal(schema.success, true);
});
