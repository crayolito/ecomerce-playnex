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
  CATALOG_UNAVAILABLE,
  CATEGORY_NOT_FOUND,
  ERROR_HTTP_STATUS,
  PRODUCT_NOT_FOUND,
} from "../../src/lib/errors/codes.ts";
import { BusinessError, toProblemDetails } from "../../src/lib/errors/problem.ts";
import { formatMoney } from "../../src/lib/currency/money.ts";
import { STORE_CURRENCIES, parseStoreCurrency } from "../../src/lib/currency/store-currency.ts";
import { guardCatalogRead } from "../../src/features/category-listing/lib/catalog-guard.ts";
import {
  CATALOG_PAGE_SIZE,
  isValidSlug,
  parsePageParam,
  queryActiveCategories,
  queryCatalogPage,
  queryCategoryBySlug,
} from "../../src/features/category-listing/lib/catalog-queries.ts";
import { buildCoverUrl, COVER_PLACEHOLDER, resolveCover } from "../../src/features/category-listing/lib/cover-url.ts";
import { catalogErrorCopy, priceErrorCopy } from "../../src/features/product-detail/lib/catalog-error-copy.ts";
import { parseInputSchema } from "../../src/features/product-detail/lib/input-schema.ts";
import { queryProductShell, queryRelatedProducts } from "../../src/features/product-detail/lib/product-queries.ts";

// ---------------------------------------------------------------------------
// Sin BD
// ---------------------------------------------------------------------------

test("moneda de tienda: solo BOB|USD; VES, vacío o basura caen al default BOB", () => {
  assert.deepEqual([...STORE_CURRENCIES], ["BOB", "USD"]);
  for (const raw of ["VES", "", "usd", "EUR", undefined, null]) {
    assert.equal(parseStoreCurrency(raw as string | undefined), "BOB", String(raw));
  }
  assert.equal(parseStoreCurrency("USD"), "USD");
});

test("formatMoney usa la moneda del DTO y rechaza montos inválidos", () => {
  assert.equal(formatMoney("100.00", "BOB"), "Bs 100,00");
  assert.equal(formatMoney("14.5", "USD"), "USD 14,50");
  for (const bad of ["1e3", "-1", "1.234", "", "abc"]) {
    assert.throws(() => formatMoney(bad, "BOB"), bad);
  }
});

test("parsePageParam: entero ≥1 acotado; cualquier otra cosa vuelve a la página 1", () => {
  assert.equal(parsePageParam(undefined), 1);
  assert.equal(parsePageParam("3"), 3);
  assert.equal(parsePageParam(["4", "9"]), 4);
  for (const bad of ["0", "-1", "abc", "1.5", "", "501", "99999999999", "1; DROP"]) {
    assert.equal(parsePageParam(bad), 1, bad);
  }
});

test("isValidSlug: kebab-case ASCII acotado", () => {
  assert.ok(isValidSlug("free-fire-diamantes"));
  assert.ok(isValidSlug("a1"));
  for (const bad of ["", "UPPER", "con espacio", "../x", "a--b", "-a", "a-", "x".repeat(121), "á", "a'b"]) {
    assert.equal(isValidSlug(bad), false, bad);
  }
});

test("cover: URL de Cloudinary solo con cloud name válido; si no, placeholder (nunca un host inventado)", () => {
  assert.equal(
    buildCoverUrl("demo", "playnex/products/gift card", 17),
    "https://res.cloudinary.com/demo/image/upload/f_auto,q_auto/v17/playnex/products/gift%20card",
  );
  assert.equal(buildCoverUrl("demo", "a/b", null), "https://res.cloudinary.com/demo/image/upload/f_auto,q_auto/a/b");
  for (const cloud of [undefined, "", "evil.com/x", "a b"]) {
    assert.equal(buildCoverUrl(cloud, "a/b", 1), null, String(cloud));
  }
  const size = { width: 640, height: 480 };
  assert.deepEqual(resolveCover({ public_id: null, version: null, width: null, height: null }, "demo", size), {
    ...COVER_PLACEHOLDER,
  });
  assert.deepEqual(resolveCover({ public_id: "a", version: 2, width: 800, height: 600 }, undefined, size), {
    ...COVER_PLACEHOLDER,
  });
  assert.deepEqual(resolveCover({ public_id: "a", version: 2, width: null, height: null }, "demo", size), {
    src: "https://res.cloudinary.com/demo/image/upload/f_auto,q_auto/v2/a",
    width: 640,
    height: 480,
  });
});

test("input_schema v1: válido pasa; claves duplicadas, campos extra, tipos o exceso fallan", () => {
  const valid = [
    { key: "uid", label: "ID de jugador", required: true },
    { key: "email", label: "Correo", required: false, type: "email", placeholder: "tu@correo.com" },
  ];
  const parsed = parseInputSchema(valid);
  assert.equal(parsed.ok, true);
  if (parsed.ok) assert.equal(parsed.fields[0].type, "text");

  const numeric = [{ key: "amount", label: "Monto", required: true, type: "number" }];
  assert.equal(parseInputSchema(numeric).ok, false);
  const manualTopup = parseInputSchema(numeric, { allowNumber: true });
  assert.equal(manualTopup.ok, true);
  if (manualTopup.ok) assert.equal(manualTopup.fields[0].type, "number");

  assert.equal(parseInputSchema([]).ok, true);
  const invalid: unknown[] = [
    null,
    {},
    [{ key: "uid", label: "A", required: true }, { key: "uid", label: "B", required: true }],
    [{ key: "UID", label: "A", required: true }],
    [{ key: "uid", label: "", required: true }],
    [{ key: "uid", label: "A", required: "yes" }],
    [{ key: "uid", label: "A", required: true, hack: 1 }],
    [{ key: "uid", label: "A", required: true, type: "password" }],
    Array.from({ length: 11 }, (_, i) => ({ key: `f${i}`, label: "x", required: true })),
  ];
  for (const raw of invalid) assert.equal(parseInputSchema(raw).ok, false, JSON.stringify(raw));
});

test("errores de catálogo: códigos y status del contrato; la falla interna sale como CATALOG_UNAVAILABLE", async () => {
  assert.equal(ERROR_HTTP_STATUS[PRODUCT_NOT_FOUND], 404);
  assert.equal(ERROR_HTTP_STATUS[CATEGORY_NOT_FOUND], 404);
  assert.equal(ERROR_HTTP_STATUS[CATALOG_UNAVAILABLE], 503);

  const passthrough = new BusinessError(PRODUCT_NOT_FOUND);
  await assert.rejects(guardCatalogRead(async () => { throw passthrough; }), (e: unknown) => e === passthrough);

  const quiet = console.error;
  console.error = () => {};
  try {
    await assert.rejects(
      guardCatalogRead(async () => { throw new Error("password authentication failed for user playnex_app"); }),
      (error: unknown) => {
        assert.ok(error instanceof BusinessError);
        assert.equal(error.code, CATALOG_UNAVAILABLE);
        const problem = toProblemDetails(error);
        assert.equal(problem.status, 503);
        assert.ok(!JSON.stringify(problem).includes("password"));
        return true;
      },
    );
  } finally {
    console.error = quiet;
  }
});

test("copy por code: desconocido cae al genérico (nunca el code crudo)", () => {
  assert.equal(priceErrorCopy("FX_RATE_MISSING"), "Precio no disponible por ahora");
  assert.equal(priceErrorCopy("ALGO_RARO"), "Precio no disponible");
  assert.equal(priceErrorCopy(undefined), "Precio no disponible");
  assert.notEqual(catalogErrorCopy("ALGO_RARO"), "ALGO_RARO");
  assert.match(catalogErrorCopy(CATALOG_UNAVAILABLE), /catálogo/i);
});

// ---------------------------------------------------------------------------
// Con BD (playnex_test, TX + ROLLBACK)
// ---------------------------------------------------------------------------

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

async function inTx(t: { skip: (reason?: string) => void }, fn: (c: PoolClient) => Promise<void>): Promise<void> {
  if (!isHappyPathAvailable()) {
    console.log("STORE_CATALOG_PG_GATED: sin playnex_test");
    t.skip("playnex_test no disponible");
    return;
  }
  await withTestTransaction(await testPool(), fn);
}

let counter = 0;
const uniq = (): string => `${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

async function seedCategory(
  c: PoolClient,
  opts: {
    status?: "active" | "hidden";
    deleted?: boolean;
    position?: number;
    description?: string | null;
  } = {},
): Promise<{ id: string; slug: string; name: string }> {
  const key = uniq();
  const row = await c.query<{ id: string }>(
    `INSERT INTO categories (name, slug, status, position, deleted_at, description)
     VALUES ($1, $2, $3, $4, CASE WHEN $6::boolean THEN now() END, $5) RETURNING id`,
    [
      `Cat ${key}`,
      `cat-${key}`,
      opts.status ?? "active",
      opts.position ?? 0,
      opts.description ?? null,
      opts.deleted ?? false,
    ],
  );
  return { id: row.rows[0].id, slug: `cat-${key}`, name: `Cat ${key}` };
}

type ProductSeed = {
  manualFulfillmentType?: "account_pool" | "code_pool" | "manual_topup" | null;
  inputSchema?: unknown;
  categoryId?: string | null;
  status?: "active" | "hidden";
  deleted?: boolean;
  featured?: boolean;
  position?: number;
  title?: string;
  description?: string | null;
  variants?: Array<{
    enabled?: boolean;
    deleted?: boolean;
    fulfillment?: "own_stock" | "manual_chat";
    inputSchema?: unknown;
    name?: string;
  }>;
};

async function seedProduct(c: PoolClient, seed: ProductSeed = {}): Promise<{ id: string; slug: string; variantIds: string[] }> {
  const key = uniq();
  const slug = `prod-${key}`;
  const product = await c.query<{ id: string }>(
    `INSERT INTO products (
       category_id, title, slug, description, status, is_featured, position, deleted_at, manual_fulfillment_type,
       input_schema
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, CASE WHEN $8::boolean THEN now() END, $9, $10::jsonb) RETURNING id`,
    [
      seed.categoryId ?? null,
      seed.title ?? `Producto ${key}`,
      slug,
      seed.description === undefined ? "Descripción corta" : seed.description,
      seed.status ?? "active",
      seed.featured ?? false,
      seed.position ?? 0,
      seed.deleted ?? false,
      seed.manualFulfillmentType ?? null,
      JSON.stringify(seed.inputSchema ?? []),
    ],
  );
  const variantIds: string[] = [];
  for (const variant of seed.variants ?? [{}]) {
    const row = await c.query<{ id: string }>(
      `INSERT INTO product_variants
         (product_id, name, fulfillment_type, price_mode, list_price, is_enabled, input_schema, deleted_at)
       VALUES ($1, $2, $3, 'fixed', 1, $4, $5::jsonb, CASE WHEN $6::boolean THEN now() END) RETURNING id`,
      [
        product.rows[0].id,
        variant.name ?? `Var ${uniq()}`,
        variant.fulfillment ?? "manual_chat",
        variant.enabled ?? true,
        JSON.stringify(variant.inputSchema ?? []),
        variant.deleted ?? false,
      ],
    );
    variantIds.push(row.rows[0].id);
  }
  return { id: product.rows[0].id, slug, variantIds };
}

const slugs = (page: { items: Array<{ slug: string }> }): string[] => page.items.map((item) => item.slug).sort();

test("listado: oculta hidden, borrados, variantes deshabilitadas/borradas y categorías hidden/borradas", async (t) => {
  await inTx(t, async (c) => {
    const category = await seedCategory(c);
    const hiddenCategory = await seedCategory(c, { status: "hidden" });
    const deletedCategory = await seedCategory(c, { deleted: true });

    const visible = await seedProduct(c, { categoryId: category.id });
    await seedProduct(c, { categoryId: category.id, status: "hidden" });
    await seedProduct(c, { categoryId: category.id, deleted: true });
    await seedProduct(c, { categoryId: category.id, variants: [{ enabled: false }] });
    await seedProduct(c, { categoryId: category.id, variants: [{ deleted: true }] });
    await seedProduct(c, { categoryId: category.id, variants: [] });
    const inHidden = await seedProduct(c, { categoryId: hiddenCategory.id });
    const inDeleted = await seedProduct(c, { categoryId: deletedCategory.id });

    const page = await queryCatalogPage(c, { page: 1, categorySlug: category.slug, cloudName: undefined });
    assert.deepEqual(slugs(page), [visible.slug]);
    assert.equal(page.total, 1);

    // Sin filtro de categoría tampoco aparecen los de categoría oculta/borrada.
    const all = await queryCatalogPage(c, { page: 1, pageSize: 500, cloudName: undefined });
    const allSlugs = new Set(all.items.map((item) => item.slug));
    assert.ok(allSlugs.has(visible.slug));
    assert.ok(!allSlugs.has(inHidden.slug), "categoría hidden");
    assert.ok(!allSlugs.has(inDeleted.slug), "categoría borrada");

    for (const hidden of [hiddenCategory, deletedCategory]) {
      const empty = await queryCatalogPage(c, { page: 1, categorySlug: hidden.slug, cloudName: undefined });
      assert.equal(empty.total, 0, hidden.slug);
    }
  });
});

test("listado: el DTO de tarjeta no lleva ningún importe", async (t) => {
  await inTx(t, async (c) => {
    const category = await seedCategory(c);
    await seedProduct(c, { categoryId: category.id });
    const page = await queryCatalogPage(c, { page: 1, categorySlug: category.slug, cloudName: "demo" });
    const [item] = page.items;
    assert.deepEqual(Object.keys(item).sort(), [
      "categoryName", "categorySlug", "description", "id", "imageAlt", "imageHeight", "imageSrc",
      "imageWidth", "isAvailable", "name", "slug", "variantIds",
    ]);
    assert.ok(!/amount|price|precio|list_price/i.test(JSON.stringify(item)));
  });
});

test("listado: paginación por servidor, orden estable, sin solapes y página fuera de rango acotada", async (t) => {
  await inTx(t, async (c) => {
    const category = await seedCategory(c);
    const created: string[] = [];
    for (let i = 0; i < 5; i++) {
      const product = await seedProduct(c, { categoryId: category.id, position: i, title: `P${i}-${uniq()}` });
      created.push(product.slug);
    }
    const base = { categorySlug: category.slug, pageSize: 2, cloudName: undefined };
    const p1 = await queryCatalogPage(c, { ...base, page: 1 });
    const p2 = await queryCatalogPage(c, { ...base, page: 2 });
    const p3 = await queryCatalogPage(c, { ...base, page: 3 });
    assert.deepEqual([p1.items.length, p2.items.length, p3.items.length], [2, 2, 1]);
    assert.deepEqual([p1.total, p1.totalPages, p3.page], [5, 3, 3]);
    assert.deepEqual([...p1.items, ...p2.items, ...p3.items].map((i) => i.slug), created);

    const beyond = await queryCatalogPage(c, { ...base, page: 99 });
    assert.equal(beyond.page, 3);
    assert.deepEqual(beyond.items.map((i) => i.slug), p3.items.map((i) => i.slug));

    const defaults = await queryCatalogPage(c, { page: 1, categorySlug: category.slug, cloudName: undefined });
    assert.equal(defaults.pageSize, CATALOG_PAGE_SIZE);
  });
});

test("listado: destacados (featuredOnly) y categoría vacía", async (t) => {
  await inTx(t, async (c) => {
    const category = await seedCategory(c);
    const featured = await seedProduct(c, { categoryId: category.id, featured: true });
    await seedProduct(c, { categoryId: category.id, featured: false });
    const page = await queryCatalogPage(c, {
      page: 1, categorySlug: category.slug, featuredOnly: true, cloudName: undefined,
    });
    assert.deepEqual(slugs(page), [featured.slug]);

    const empty = await seedCategory(c);
    const none = await queryCatalogPage(c, { page: 1, categorySlug: empty.slug, cloudName: undefined });
    assert.deepEqual([none.items.length, none.total, none.totalPages, none.page], [0, 0, 1, 1]);
  });
});

test("listado: disponibilidad derivada (manual_chat disponible; own_stock sin unidades agotado)", async (t) => {
  await inTx(t, async (c) => {
    const category = await seedCategory(c);
    const manual = await seedProduct(c, { categoryId: category.id, variants: [{ fulfillment: "manual_chat" }] });
    const noStock = await seedProduct(c, { categoryId: category.id, variants: [{ fulfillment: "own_stock" }] });
    const page = await queryCatalogPage(c, { page: 1, categorySlug: category.slug, cloudName: undefined });
    const bySlug = new Map(page.items.map((item) => [item.slug, item]));
    assert.equal(bySlug.get(manual.slug)?.isAvailable, true);
    assert.equal(bySlug.get(noStock.slug)?.isAvailable, false);
    assert.deepEqual(bySlug.get(manual.slug)?.variantIds, manual.variantIds);
  });
});

test("listado: portada de Cloudinary (is_cover primero) con cloud name; placeholder sin portada", async (t) => {
  await inTx(t, async (c) => {
    const category = await seedCategory(c);
    const withCover = await seedProduct(c, { categoryId: category.id, position: 1 });
    await c.query(
      `INSERT INTO product_images (product_id, public_id, version, width, height, is_cover, position)
       VALUES ($1, 'p/other', 1, 10, 10, false, 0), ($1, 'p/cover', 7, 800, 600, true, 5)`,
      [withCover.id],
    );
    const without = await seedProduct(c, { categoryId: category.id, position: 2 });

    const page = await queryCatalogPage(c, { page: 1, categorySlug: category.slug, cloudName: "demo" });
    const bySlug = new Map(page.items.map((item) => [item.slug, item]));
    const cover = bySlug.get(withCover.slug)!;
    assert.equal(cover.imageSrc, "https://res.cloudinary.com/demo/image/upload/f_auto,q_auto/v7/p/cover");
    assert.deepEqual([cover.imageWidth, cover.imageHeight], [800, 600]);
    assert.equal(bySlug.get(without.slug)!.imageSrc, COVER_PLACEHOLDER.src);

    const noCloud = await queryCatalogPage(c, { page: 1, categorySlug: category.slug, cloudName: undefined });
    assert.equal(noCloud.items.find((i) => i.slug === withCover.slug)!.imageSrc, COVER_PLACEHOLDER.src);
  });
});

test("categorías: solo activas; por slug devuelve null si es hidden, borrada, inexistente o inválida", async (t) => {
  await inTx(t, async (c) => {
    const active = await seedCategory(c);
    const hidden = await seedCategory(c, { status: "hidden" });
    const deleted = await seedCategory(c, { deleted: true });

    const list = (await queryActiveCategories(c)).map((category) => category.slug);
    assert.ok(list.includes(active.slug));
    assert.ok(!list.includes(hidden.slug));
    assert.ok(!list.includes(deleted.slug));

    assert.deepEqual(await queryCategoryBySlug(c, active.slug), { id: active.id, slug: active.slug, name: active.name });
    assert.equal(await queryCategoryBySlug(c, hidden.slug), null);
    assert.equal(await queryCategoryBySlug(c, deleted.slug), null);
    assert.equal(await queryCategoryBySlug(c, "no-existe"), null);

    const forbidden = { query: async () => { throw new Error("slug inválido no debe tocar BD"); } } as unknown as Pool;
    assert.equal(await queryCategoryBySlug(forbidden, "../etc/passwd"), null);
  });
});

test("categorías: queryCategoryBySlug expone description recortada solo cuando existe", async (t) => {
  await inTx(t, async (c) => {
    const withDescription = await seedCategory(c, { description: "  Texto SEO de categoría  " });
    const withoutDescription = await seedCategory(c, { description: "   " });

    assert.deepEqual(await queryCategoryBySlug(c, withDescription.slug), {
      id: withDescription.id,
      slug: withDescription.slug,
      name: withDescription.name,
      description: "Texto SEO de categoría",
    });
    assert.deepEqual(await queryCategoryBySlug(c, withoutDescription.slug), {
      id: withoutDescription.id,
      slug: withoutDescription.slug,
      name: withoutDescription.name,
    });
  });
});

test("PDP: solo productos visibles con ≥1 variante habilitada; solo variantes habilitadas", async (t) => {
  await inTx(t, async (c) => {
    const category = await seedCategory(c);
    const hiddenCategory = await seedCategory(c, { status: "hidden" });
    const product = await seedProduct(c, {
      categoryId: category.id,
      variants: [{ name: "Habilitada" }, { name: "Apagada", enabled: false }, { name: "Borrada", deleted: true }],
    });
    const found = await queryProductShell(c, product.slug, undefined);
    assert.ok(found);
    assert.deepEqual(found.shell.variants.map((v) => v.name), ["Habilitada"]);
    assert.equal(found.shell.categoryName, category.name);
    assert.equal(found.categoryId, category.id);

    const hidden = await seedProduct(c, { categoryId: category.id, status: "hidden" });
    const deleted = await seedProduct(c, { categoryId: category.id, deleted: true });
    const noVariants = await seedProduct(c, { categoryId: category.id, variants: [{ enabled: false }] });
    const inHidden = await seedProduct(c, { categoryId: hiddenCategory.id });
    for (const slug of [hidden.slug, deleted.slug, noVariants.slug, inHidden.slug, "no-existe", "../x", "UPPER"]) {
      assert.equal(await queryProductShell(c, slug, undefined), null, slug);
    }
  });
});

test("PDP: input_schema del producto se mapea a campos y lo heredan todas las variantes; inválido deja requiredFields=null", async (t) => {
  await inTx(t, async (c) => {
    const product = await seedProduct(c, {
      manualFulfillmentType: "manual_topup",
      inputSchema: [
        { key: "uid", label: "ID", required: true, placeholder: "123" },
        { key: "amount", label: "Monto", required: true, type: "number" },
      ],
      variants: [
        { name: "Con campos", inputSchema: [{ key: "legacy", label: "Legado", required: true }] },
        { name: "Sin schema propio", inputSchema: [] },
      ],
    });
    const found = await queryProductShell(c, product.slug, undefined);
    assert.ok(found);
    assert.deepEqual(found.shell.requiredFields, [
      { id: "uid", label: "ID", required: true, inputType: "text", placeholder: "123" },
      { id: "amount", label: "Monto", required: true, inputType: "number" },
    ]);
    for (const variant of found.shell.variants) {
      assert.deepEqual(variant.requiredFields, found.shell.requiredFields, variant.name);
    }

    const validText = await seedProduct(c, {
      manualFulfillmentType: "manual_topup",
      inputSchema: [{ key: "uid", label: "ID", required: true, placeholder: "123" }],
    });
    const validTextShell = await queryProductShell(c, validText.slug, undefined);
    assert.ok(validTextShell);
    assert.deepEqual(validTextShell.shell.variants[0].requiredFields, [
      { id: "uid", label: "ID", required: true, inputType: "text", placeholder: "123" },
    ]);

    const broken = await seedProduct(c, {
      manualFulfillmentType: "manual_topup",
      inputSchema: [{ key: "BAD KEY", label: "x", required: true }],
    });
    const brokenShell = await queryProductShell(c, broken.slug, undefined);
    assert.ok(brokenShell);
    assert.equal(brokenShell.shell.requiredFields, null);
    assert.equal(brokenShell.shell.variants[0].requiredFields, null);

    const nonManual = await seedProduct(c, {
      inputSchema: [{ key: "amount", label: "Monto", required: true, type: "number" }],
    });
    const nonManualShell = await queryProductShell(c, nonManual.slug, undefined);
    assert.ok(nonManualShell);
    assert.equal(nonManualShell.shell.requiredFields, null);
    assert.equal(nonManualShell.shell.variants[0].requiredFields, null);

    const accountPool = await seedProduct(c, {
      manualFulfillmentType: "account_pool",
      inputSchema: [],
      variants: [{ name: "Legado", inputSchema: [{ key: "qty", label: "Cantidad", required: true, type: "number" }] }],
    });
    const accountPoolShell = await queryProductShell(c, accountPool.slug, undefined);
    assert.ok(accountPoolShell);
    assert.deepEqual(accountPoolShell.shell.requiredFields, []);
    assert.deepEqual(accountPoolShell.shell.variants[0].requiredFields, []);
  });
});

test("PDP: relacionados = misma categoría, visibles, sin el propio producto; sin categoría → ninguno", async (t) => {
  await inTx(t, async (c) => {
    const category = await seedCategory(c);
    const main = await seedProduct(c, { categoryId: category.id, position: 0 });
    const sibling = await seedProduct(c, { categoryId: category.id, position: 1 });
    await seedProduct(c, { categoryId: category.id, status: "hidden" });
    await seedProduct(c, { categoryId: category.id, variants: [{ enabled: false }] });
    const otherCategory = await seedCategory(c);
    await seedProduct(c, { categoryId: otherCategory.id });

    const related = await queryRelatedProducts(c, {
      productId: main.id,
      categoryIds: [category.id],
      cloudName: undefined,
    });
    assert.deepEqual(related.map((item) => item.slug), [sibling.slug]);
    assert.ok(!/amount|price|precio/i.test(JSON.stringify(related)));

    assert.deepEqual(
      await queryRelatedProducts(c, { productId: main.id, categoryIds: [], cloudName: undefined }),
      [],
    );
  });
});
