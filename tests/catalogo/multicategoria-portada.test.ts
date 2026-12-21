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
import { queryCatalogPage } from "../../src/features/category-listing/lib/catalog-queries.ts";
import { COVER_PLACEHOLDER } from "../../src/features/category-listing/lib/cover-url.ts";
import {
  queryProductShell,
  queryRelatedProducts,
} from "../../src/features/product-detail/lib/product-queries.ts";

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
    console.log("MULTICATEGORIA_PG_GATED: sin playnex_test");
    t.skip("playnex_test no disponible");
    return;
  }
  await withTestTransaction(await testPool(), fn);
}

let counter = 0;
const uniq = (): string => `${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

async function seedCategory(
  c: PoolClient,
  opts: { status?: "active" | "hidden"; deleted?: boolean; position?: number; imageUrl?: string | null } = {},
): Promise<{ id: string; slug: string; name: string }> {
  const key = uniq();
  const row = await c.query<{ id: string }>(
    `INSERT INTO categories (name, slug, status, position, image_url, deleted_at)
     VALUES ($1, $2, $3, $4, $5, CASE WHEN $6::boolean THEN now() END) RETURNING id`,
    [
      `Cat ${key}`,
      `cat-${key}`,
      opts.status ?? "active",
      opts.position ?? 0,
      opts.imageUrl ?? null,
      opts.deleted ?? false,
    ],
  );
  return { id: row.rows[0].id, slug: `cat-${key}`, name: `Cat ${key}` };
}

type ProductSeed = {
  categoryId?: string | null;
  categories?: Array<{ id: string; position?: number }>;
  coverCategoryId?: string | null;
  status?: "active" | "hidden";
  deleted?: boolean;
  manualFulfillmentType?: "account_pool" | "code_pool" | "manual_topup" | null;
  inputSchema?: unknown;
  variants?: Array<{ name?: string; inputSchema?: unknown }>;
};

async function seedProduct(
  c: PoolClient,
  seed: ProductSeed = {},
): Promise<{ id: string; slug: string }> {
  const key = uniq();
  const slug = `prod-${key}`;
  const product = await c.query<{ id: string }>(
    `INSERT INTO products (
       category_id, cover_category_id, title, slug, description, status, is_featured, position,
       deleted_at, manual_fulfillment_type, input_schema
     ) VALUES ($1, $2, $3, $4, 'Descripción', $5, false, 0, CASE WHEN $6::boolean THEN now() END, $7, $8::jsonb)
     RETURNING id`,
    [
      seed.categories !== undefined ? (seed.categories[0]?.id ?? seed.categoryId ?? null) : (seed.categoryId ?? null),
      seed.coverCategoryId ?? null,
      `Producto ${key}`,
      slug,
      seed.status ?? "active",
      seed.deleted ?? false,
      seed.manualFulfillmentType ?? null,
      JSON.stringify(seed.inputSchema ?? []),
    ],
  );
  const productId = product.rows[0].id;
  for (const [index, link] of (seed.categories ?? []).entries()) {
    await c.query(
      `INSERT INTO product_categories (product_id, category_id, position) VALUES ($1, $2, $3)`,
      [productId, link.id, link.position ?? index],
    );
  }
  for (const variant of seed.variants ?? [{ name: "v1" }]) {
    await c.query(
      `INSERT INTO product_variants
         (product_id, name, fulfillment_type, price_mode, list_price, is_enabled, input_schema)
       VALUES ($1, $2, 'manual_chat', 'fixed', 1, true, $3::jsonb)`,
      [productId, variant.name ?? `Var ${uniq()}`, JSON.stringify(variant.inputSchema ?? [])],
    );
  }
  return { id: productId, slug };
}

const slugsOf = (page: { items: Array<{ slug: string }> }): string[] =>
  page.items.map((item) => item.slug);

test("multi-categoría: producto en 2 categorías aparece en ambas vistas y filtros; portada sale de la categoría de portada", async (t) => {
  await inTx(t, async (c) => {
    const catA = await seedCategory(c, { position: 0, imageUrl: "https://cdn.example/cat-a.png" });
    const catB = await seedCategory(c, { position: 1, imageUrl: "https://cdn.example/cat-b.png" });
    const product = await seedProduct(c, {
      categories: [{ id: catA.id, position: 0 }, { id: catB.id, position: 1 }],
      coverCategoryId: catB.id,
    });

    for (const category of [catA, catB]) {
      const page = await queryCatalogPage(c, {
        page: 1,
        categorySlug: category.slug,
        cloudName: "demo",
      });
      assert.ok(slugsOf(page).includes(product.slug), category.slug);
      const item = page.items.find((row) => row.slug === product.slug)!;
      assert.equal(item.imageSrc, "https://cdn.example/cat-b.png");
    }

    const shell = await queryProductShell(c, product.slug, "demo");
    assert.ok(shell);
    assert.equal(shell.shell.categoryName, catB.name);
    assert.equal(shell.shell.categoryImageUrl, "https://cdn.example/cat-b.png");
    assert.equal(shell.shell.imageSrc, "https://cdn.example/cat-b.png");
    assert.deepEqual(new Set(shell.categoryIds), new Set([catA.id, catB.id]));

    const related = await queryRelatedProducts(c, {
      productId: product.id,
      categoryIds: shell.categoryIds,
      cloudName: "demo",
    });
    assert.equal(related.length, 0);
  });
});

test("multi-categoría: relacionados comparten cualquier categoría activa asignada", async (t) => {
  await inTx(t, async (c) => {
    const catA = await seedCategory(c);
    const catB = await seedCategory(c);
    const main = await seedProduct(c, { categories: [{ id: catA.id }, { id: catB.id }] });
    const shared = await seedProduct(c, { categories: [{ id: catB.id }] });
    const onlyOther = await seedCategory(c);
    await seedProduct(c, { categories: [{ id: onlyOther.id }] });

    const related = await queryRelatedProducts(c, {
      productId: main.id,
      categoryIds: [catA.id, catB.id],
      cloudName: "demo",
    });
    assert.deepEqual(related.map((item) => item.slug), [shared.slug]);
  });
});

test("visibilidad: producto sin categorías sigue visible; todas las categorías borradas/ocultas ⇒ oculto", async (t) => {
  await inTx(t, async (c) => {
    const active = await seedCategory(c);
    const hidden = await seedCategory(c, { status: "hidden" });
    const deleted = await seedCategory(c, { deleted: true });

    const uncategorized = await seedProduct(c, { categoryId: null });
    const onlyHidden = await seedProduct(c, { categories: [{ id: hidden.id }] });
    // Categoría legada activa pero con vínculos a categorías no vivas: manda
    // `product_categories` y el producto queda oculto.
    const linkedHiddenLegacyActive = await seedProduct(c, {
      categoryId: active.id,
      categories: [{ id: hidden.id }],
    });
    const onlyDeleted = await seedProduct(c, { categories: [{ id: deleted.id }] });
    const activeInRepo = await seedProduct(c, { categories: [{ id: active.id }] });

    const all = await queryCatalogPage(c, { page: 1, pageSize: 500, cloudName: undefined });
    const allSlugs = new Set(slugsOf(all));
    assert.ok(allSlugs.has(uncategorized.slug), "sin categorías visible");
    assert.ok(allSlugs.has(activeInRepo.slug), "categoría activa visible");
    assert.ok(!allSlugs.has(onlyHidden.slug), "solo categoría oculta");
    assert.ok(!allSlugs.has(onlyDeleted.slug), "solo categoría borrada");
    assert.ok(!allSlugs.has(linkedHiddenLegacyActive.slug), "vínculo no vivo oculta aunque legado activo");

    const activeView = await queryCatalogPage(c, {
      page: 1,
      categorySlug: active.slug,
      cloudName: undefined,
    });
    assert.deepEqual(slugsOf(activeView), [activeInRepo.slug]);
    assert.ok(!slugsOf(activeView).includes(linkedHiddenLegacyActive.slug));

    assert.equal(await queryProductShell(c, uncategorized.slug, undefined).then((r) => r !== null), true);
    assert.equal(await queryProductShell(c, onlyHidden.slug, undefined), null);
    assert.equal(await queryProductShell(c, onlyDeleted.slug, undefined), null);
    assert.equal(await queryProductShell(c, linkedHiddenLegacyActive.slug, undefined), null);
  });
});

test("portada: imagen propia del producto primero; sin imagen propia cae a la categoría de portada; sin ambas a placeholder", async (t) => {
  await inTx(t, async (c) => {
    const catWithImage = await seedCategory(c, { position: 0, imageUrl: "https://cdn.example/cat-own.png" });
    const noImageCover = await seedCategory(c, { position: 1, imageUrl: null });
    const withImageOther = await seedCategory(c, { position: 2, imageUrl: "https://cdn.example/other.png" });

    // Producto con imagen propia + categoría con imagen: gana la imagen propia del producto.
    const productWithOwnImage = await seedProduct(c, {
      categories: [{ id: catWithImage.id, position: 0 }],
      coverCategoryId: catWithImage.id,
    });
    await c.query(
      `INSERT INTO product_images (product_id, public_id, version, width, height, is_cover, position)
       VALUES ($1, 'p/own-cover', 5, 1000, 1250, true, 0)`,
      [productWithOwnImage.id],
    );
    const ownPage = await queryCatalogPage(c, {
      page: 1,
      categorySlug: catWithImage.slug,
      cloudName: "demo",
    });
    const ownItem = ownPage.items.find((row) => row.slug === productWithOwnImage.slug)!;
    assert.equal(
      ownItem.imageSrc,
      "https://res.cloudinary.com/demo/image/upload/f_auto,q_auto/v5/p/own-cover",
    );
    assert.deepEqual([ownItem.imageWidth, ownItem.imageHeight], [1000, 1250]);

    const ownShell = await queryProductShell(c, productWithOwnImage.slug, "demo");
    assert.ok(ownShell);
    assert.equal(
      ownShell.shell.imageSrc,
      "https://res.cloudinary.com/demo/image/upload/f_auto,q_auto/v5/p/own-cover",
    );
    assert.equal(
      ownShell.shell.categoryImageUrl,
      "https://cdn.example/cat-own.png",
      "la portada de categoría sigue siendo el fondo del PDP",
    );

    // Sin imagen propia (o sin Cloudinary) cae a la imagen de otra categoría asignada.
    const productWithSharedImage = await seedProduct(c, {
      categories: [{ id: noImageCover.id, position: 0 }, { id: withImageOther.id, position: 1 }],
      coverCategoryId: noImageCover.id,
    });
    const sharedShell = await queryProductShell(c, productWithSharedImage.slug, "demo");
    assert.ok(sharedShell);
    assert.equal(sharedShell.shell.categoryName, noImageCover.name);
    assert.equal(sharedShell.shell.imageSrc, "https://cdn.example/other.png");

    const ownNoCloud = await queryCatalogPage(c, {
      page: 1,
      categorySlug: catWithImage.slug,
      cloudName: undefined,
    });
    assert.equal(
      ownNoCloud.items.find((row) => row.slug === productWithOwnImage.slug)!.imageSrc,
      "https://cdn.example/cat-own.png",
    );

    // Sin imagen propia ni de categoría: placeholder.
    const catNoImage = await seedCategory(c, { imageUrl: null });
    const productWithoutAnyImage = await seedProduct(c, { categories: [{ id: catNoImage.id }] });
    const noImagePage = await queryCatalogPage(c, {
      page: 1,
      categorySlug: catNoImage.slug,
      cloudName: "demo",
    });
    assert.equal(
      noImagePage.items.find((row) => row.slug === productWithoutAnyImage.slug)!.imageSrc,
      COVER_PLACEHOLDER.src,
    );
  });
});

test("PDP: manual_topup usa products.input_schema y lo heredan todas las variantes; account_pool no usa el schema legado de la variante", async (t) => {
  await inTx(t, async (c) => {
    const topup = await seedProduct(c, {
      manualFulfillmentType: "manual_topup",
      inputSchema: [
        { key: "player_id", label: "ID", required: true, type: "text" },
        { key: "amount", label: "Monto", required: true, type: "number" },
      ],
      variants: [
        { name: "Sin schema propio", inputSchema: [] },
        { name: "Con schema legado", inputSchema: [{ key: "otro", label: "Otro", required: true }] },
      ],
    });
    const topupShell = await queryProductShell(c, topup.slug, undefined);
    assert.ok(topupShell);
    assert.deepEqual(topupShell.shell.requiredFields, [
      { id: "player_id", label: "ID", required: true, inputType: "text" },
      { id: "amount", label: "Monto", required: true, inputType: "number" },
    ]);
    for (const variant of topupShell.shell.variants) {
      assert.deepEqual(variant.requiredFields, topupShell.shell.requiredFields, variant.name);
    }

    const accountPool = await seedProduct(c, {
      manualFulfillmentType: "account_pool",
      inputSchema: [],
      variants: [
        { name: "Legado", inputSchema: [{ key: "uid", label: "UID", required: true, type: "text" }] },
      ],
    });
    const poolShell = await queryProductShell(c, accountPool.slug, undefined);
    assert.ok(poolShell);
    assert.deepEqual(poolShell.shell.requiredFields, []);
    assert.deepEqual(poolShell.shell.variants[0].requiredFields, []);
  });
});
