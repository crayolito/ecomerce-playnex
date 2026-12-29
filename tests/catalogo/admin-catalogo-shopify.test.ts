import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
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
  CATEGORY_NOT_FOUND,
  INPUT_SCHEMA_INVALID,
  PRODUCT_NOT_FOUND,
  VALIDATION_FAILED,
  VARIANT_NOT_FOUND,
} from "../../src/lib/errors/codes.ts";
import { resetRateLimit } from "../../src/lib/rate-limit/memory-rate-limit.ts";
import type { SessionDTO } from "../../src/lib/session/types.ts";
import type { ActionResult, AdminDeps } from "../../src/features/admin/data/admin-mutation.ts";
import { catalogCommands, type CatalogCommands } from "../../src/features/admin/data/catalog-admin-commands.ts";

// ---------------------------------------------------------------------------
// Infra de test (mismo patrón que admin-catalog.test.ts)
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

const TEST_IP = "203.0.113.9";

function savepointPool(c: PoolClient): AdminDeps["pool"] {
  const wrapper = {
    query: (text: string, params?: unknown[]) => {
      if (text === "BEGIN") return c.query("SAVEPOINT admin_mutation");
      if (text === "COMMIT") return c.query("RELEASE SAVEPOINT admin_mutation");
      if (text === "ROLLBACK") return c.query("ROLLBACK TO SAVEPOINT admin_mutation");
      return c.query(text, params);
    },
    release: () => {},
  };
  return {
    connect: async () => wrapper,
    query: (text: string, params?: unknown[]) => c.query(text, params),
  } as unknown as AdminDeps["pool"];
}

type Harness = {
  commands: CatalogCommands;
  c: PoolClient;
  adminId: string;
};

async function withAdmin(
  t: { skip: (reason?: string) => void },
  fn: (h: Harness) => Promise<void>,
): Promise<void> {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  await withTestTransaction(await testPool(), async (c) => {
    const admin = await c.query<{ id: string }>(
      `INSERT INTO users (email, password_hash, role) VALUES ($1, 'x', 'admin') RETURNING id`,
      [`admin-${randomUUID()}@test.local`],
    );
    const adminId = admin.rows[0].id;
    resetRateLimit(`admin:mutation:${adminId}`);
    const session: SessionDTO = { userId: adminId, role: "admin" };
    const deps: AdminDeps = {
      getSession: async () => session,
      getIp: async () => TEST_IP,
      pool: savepointPool(c),
      invalidate: () => {},
      securitySink: () => {},
    };
    await fn({ commands: catalogCommands(deps), c, adminId });
  });
}

function okData<T>(result: ActionResult<T>): T {
  assert.equal(result.ok, true, JSON.stringify(result));
  return (result as { ok: true; data: T }).data;
}

function errorOf(result: ActionResult<unknown>): { code: string; fields?: Record<string, string[]> } {
  assert.equal(result.ok, false, "se esperaba error");
  return (result as { ok: false; error: { code: string; fields?: Record<string, string[]> } }).error;
}

const uniq = (): string => randomUUID().slice(0, 8);

async function seedCategory(
  h: Harness,
  options: { imageUrl?: string | null } = {},
): Promise<{ id: string; name: string; slug: string; imageUrl: string | null }> {
  const slug = `cat-${uniq()}`;
  const name = `Cat ${slug}`;
  const imageUrl = options.imageUrl ?? null;
  const data = okData(
    await h.commands.createCategory({ name, slug, icon: "gift", ...(imageUrl ? { imageUrl } : {}) }),
  ) as { id: string; slug: string };
  return { id: data.id, name, slug: data.slug, imageUrl };
}

async function seedProduct(
  h: Harness,
  input: Record<string, unknown> = {},
): Promise<Record<string, unknown>> {
  return okData(
    await h.commands.createProduct({
      title: `Prod ${uniq()}`,
      slug: `prod-${uniq()}`,
      ...input,
    }),
  ) as Record<string, unknown>;
}

// ---------------------------------------------------------------------------
// S1 — multi-categoría, portada y filtro
// ---------------------------------------------------------------------------

test("S1: producto multi-categoría con portada, DTO y filtro por categoría", async (t) => {
  await withAdmin(t, async (h) => {
    const catA = await seedCategory(h, { imageUrl: "https://images.example.test/a.jpg" });
    const catB = await seedCategory(h, { imageUrl: "https://images.example.test/b.jpg" });
    const catC = await seedCategory(h, { imageUrl: "https://images.example.test/c.jpg" });

    const slug = `prod-${uniq()}`;
    const created = okData(
      await h.commands.createProduct({
        title: `Multi ${slug}`,
        slug,
        status: "active",
        categoryIds: [catB.id, catA.id],
        coverCategoryId: catB.id,
      }),
    ) as { id: string; category_id: string | null; cover_category_id: string | null };
    assert.equal(created.category_id, catB.id);
    assert.equal(created.cover_category_id, catB.id);

    const links = await h.c.query<{ category_id: string; position: number }>(
      `SELECT category_id, position FROM product_categories WHERE product_id = $1 ORDER BY position`,
      [created.id],
    );
    assert.deepEqual(links.rows, [
      { category_id: catB.id, position: 0 },
      { category_id: catA.id, position: 1 },
    ]);

    const dto = okData(await h.commands.getProduct({ id: created.id })) as {
      categoryId: string | null;
      categoryName: string | null;
      categoryIds: string[];
      categories: Array<{ id: string; name: string; slug: string; imageUrl: string | null }>;
      coverCategoryId: string | null;
      coverSrc: string | null;
    };
    assert.equal(dto.categoryId, catB.id);
    assert.equal(dto.categoryName, catB.name);
    assert.deepEqual(dto.categoryIds, [catB.id, catA.id]);
    assert.deepEqual(dto.categories, [
      { id: catB.id, name: catB.name, slug: catB.slug, imageUrl: catB.imageUrl },
      { id: catA.id, name: catA.name, slug: catA.slug, imageUrl: catA.imageUrl },
    ]);
    assert.equal(dto.coverCategoryId, catB.id);
    assert.equal(dto.coverSrc, catB.imageUrl);

    const listed = okData(await h.commands.listProducts({ q: slug, category: catA.id })) as {
      items: Array<{ id: string; categoryIds: string[]; coverSrc: string | null }>;
    };
    assert.deepEqual(listed.items.map((item) => item.id), [created.id]);
    assert.deepEqual(listed.items[0].categoryIds, [catB.id, catA.id]);
    assert.equal(listed.items[0].coverSrc, catB.imageUrl);

    const byB = okData(await h.commands.listProducts({ q: slug, category: catB.id })) as { total: number };
    assert.equal(byB.total, 1);
    const byC = okData(await h.commands.listProducts({ q: slug, category: catC.id })) as { total: number };
    assert.equal(byC.total, 0);

    // Cambiar portada entre categorías asignadas.
    okData(await h.commands.updateProduct({ id: created.id, coverCategoryId: catA.id }));
    const withCoverA = okData(await h.commands.getProduct({ id: created.id })) as {
      coverCategoryId: string | null;
      coverSrc: string | null;
    };
    assert.equal(withCoverA.coverCategoryId, catA.id);
    assert.equal(withCoverA.coverSrc, catA.imageUrl);

    // Quitar la categoría que era portada reasigna la portada a la primera restante.
    okData(await h.commands.updateProduct({ id: created.id, coverCategoryId: catB.id }));
    okData(await h.commands.updateProduct({ id: created.id, categoryIds: [catA.id] }));
    const reduced = okData(await h.commands.getProduct({ id: created.id })) as {
      categoryId: string | null;
      categoryIds: string[];
      coverCategoryId: string | null;
      coverSrc: string | null;
    };
    assert.deepEqual(reduced.categoryIds, [catA.id]);
    assert.equal(reduced.categoryId, catA.id);
    assert.equal(reduced.coverCategoryId, catA.id);
    assert.equal(reduced.coverSrc, catA.imageUrl);
    const remaining = await h.c.query<{ category_id: string; position: number }>(
      `SELECT category_id, position FROM product_categories WHERE product_id = $1`,
      [created.id],
    );
    assert.deepEqual(remaining.rows, [{ category_id: catA.id, position: 0 }]);

    // Portada fuera de las categorías asignadas → VALIDATION_FAILED.
    assert.equal(
      errorOf(await h.commands.updateProduct({ id: created.id, coverCategoryId: catC.id })).code,
      VALIDATION_FAILED,
    );
    // null limpia portada y cae al fallback legado de product_images (sin cloud name → null).
    const cleared = okData(
      await h.commands.updateProduct({ id: created.id, coverCategoryId: null }),
    ) as { cover_category_id: string | null };
    assert.equal(cleared.cover_category_id, null);
    const clearedDto = okData(await h.commands.getProduct({ id: created.id })) as {
      coverCategoryId: string | null;
      coverSrc: string | null;
    };
    assert.equal(clearedDto.coverCategoryId, null);
    assert.equal(clearedDto.coverSrc, null);

    // productCount de la categoría cuenta el producto vinculado una sola vez.
    let categoryRow: { id: string; productCount: number } | undefined;
    for (let page = 1; page <= 50 && !categoryRow; page += 1) {
      const categories = okData(await h.commands.listCategories({ page })) as {
        items: Array<{ id: string; productCount: number }>;
        totalPages: number;
      };
      categoryRow = categories.items.find((item) => item.id === catA.id);
      if (page >= categories.totalPages) break;
    }
    assert.ok(categoryRow);
    assert.equal(categoryRow.productCount, 1);
  });
});

test("S1: DTO admin expone productImageSrc de la imagen propia (null sin Cloudinary; URL con Cloudinary) y conserva coverSrc", async (t) => {
  await withAdmin(t, async (h) => {
    const cat = await seedCategory(h, { imageUrl: "https://images.example.test/cat.jpg" });
    const slug = `prod-img-${uniq()}`;
    const created = await seedProduct(h, {
      title: `Prod imagen ${slug}`,
      slug,
      status: "active",
      categoryIds: [cat.id],
      coverCategoryId: cat.id,
    });
    const productId = String(created.id);
    okData(
      await h.commands.setProductCover({
        productId,
        publicId: "p/own-image",
        version: 4,
        width: 1000,
        height: 1250,
        format: "jpg",
      }),
    );

    const savedCloudName = process.env.CLOUDINARY_CLOUD_NAME;
    try {
      delete process.env.CLOUDINARY_CLOUD_NAME;
      const withoutCloud = okData(await h.commands.getProduct({ id: productId })) as {
        productImageSrc: string | null;
        coverSrc: string | null;
      };
      assert.equal(withoutCloud.productImageSrc, null, "sin CLOUDINARY_CLOUD_NAME no se inventa URL");
      assert.equal(withoutCloud.coverSrc, cat.imageUrl, "coverSrc conserva la portada de categoría");

      process.env.CLOUDINARY_CLOUD_NAME = "demo";
      const withCloud = okData(await h.commands.getProduct({ id: productId })) as {
        productImageSrc: string | null;
        coverSrc: string | null;
      };
      assert.equal(
        withCloud.productImageSrc,
        "https://res.cloudinary.com/demo/image/upload/f_auto,q_auto/v4/p/own-image",
      );
      assert.equal(withCloud.coverSrc, cat.imageUrl);

      const listed = okData(await h.commands.listProducts({ q: slug })) as {
        items: Array<{ id: string; productImageSrc: string | null }>;
      };
      const item = listed.items.find((row) => row.id === productId);
      assert.ok(item);
      assert.equal(
        item.productImageSrc,
        "https://res.cloudinary.com/demo/image/upload/f_auto,q_auto/v4/p/own-image",
      );
    } finally {
      if (savedCloudName === undefined) delete process.env.CLOUDINARY_CLOUD_NAME;
      else process.env.CLOUDINARY_CLOUD_NAME = savedCloudName;
    }
  });
});

test("S1: categoría borrada deja de contar como vínculo vivo (filtro none) y dedupe preserva orden", async (t) => {
  await withAdmin(t, async (h) => {
    const catA = await seedCategory(h);
    const catB = await seedCategory(h);
    const slug = `dedupe-${uniq()}`;
    const created = okData(
      await h.commands.createProduct({
        title: `Dedupe ${slug}`,
        slug,
        status: "active",
        categoryIds: [catA.id, catA.id, catB.id],
      }),
    ) as { id: string; category_id: string | null; cover_category_id: string | null };
    assert.equal(created.category_id, catA.id);
    assert.equal(created.cover_category_id, catA.id);
    const links = await h.c.query<{ category_id: string; position: number }>(
      `SELECT category_id, position FROM product_categories WHERE product_id = $1 ORDER BY position`,
      [created.id],
    );
    assert.deepEqual(links.rows, [
      { category_id: catA.id, position: 0 },
      { category_id: catB.id, position: 1 },
    ]);

    okData(await h.commands.deleteCategory({ id: catA.id }));
    okData(await h.commands.deleteCategory({ id: catB.id }));
    const byDeleted = okData(await h.commands.listProducts({ q: slug, category: catA.id })) as {
      total: number;
    };
    assert.equal(byDeleted.total, 0);
    const none = okData(await h.commands.listProducts({ q: slug, category: "none" })) as {
      items: Array<{ id: string; categoryIds: string[]; categoryId: string | null; categoryName: string | null }>;
    };
    assert.equal(none.items.length, 1);
    assert.deepEqual(none.items[0].categoryIds, []);
    assert.equal(none.items[0].categoryId, null);
    assert.equal(none.items[0].categoryName, null);
  });
});

test("S1: validaciones de categorías — inexistente, borrada y portada fuera de categoryIds", async (t) => {
  await withAdmin(t, async (h) => {
    const catA = await seedCategory(h);
    const catB = await seedCategory(h);
    const gone = await seedCategory(h);
    okData(await h.commands.deleteCategory({ id: gone.id }));

    const slug = `invalid-cats-${uniq()}`;
    assert.equal(
      errorOf(
        await h.commands.createProduct({
          title: "Bad",
          slug,
          categoryIds: [catA.id, randomUUID()],
        }),
      ).code,
      CATEGORY_NOT_FOUND,
    );
    assert.equal(
      errorOf(await h.commands.createProduct({ title: "Bad", slug, categoryIds: [gone.id] })).code,
      CATEGORY_NOT_FOUND,
    );
    assert.equal(
      errorOf(
        await h.commands.createProduct({
          title: "Bad",
          slug,
          categoryIds: [catA.id],
          coverCategoryId: catB.id,
        }),
      ).code,
      VALIDATION_FAILED,
    );
    const count = await h.c.query<{ n: number }>(`SELECT count(*)::int AS n FROM products WHERE slug = $1`, [
      slug,
    ]);
    assert.equal(count.rows[0].n, 0, "un rechazo no deja producto");

    const created = okData(
      await h.commands.createProduct({ title: "Ok", slug, categoryIds: [catA.id, catB.id] }),
    ) as { id: string; cover_category_id: string | null };
    assert.equal(created.cover_category_id, catA.id, "portada por defecto = primera categoría");
    assert.equal(
      errorOf(
        await h.commands.updateProduct({
          id: created.id,
          categoryIds: [catA.id, randomUUID()],
        }),
      ).code,
      CATEGORY_NOT_FOUND,
    );
    assert.equal(
      errorOf(await h.commands.updateProduct({ id: created.id, categoryId: gone.id })).code,
      CATEGORY_NOT_FOUND,
    );
  });
});

test("S1: category options incluye slug e imageUrl de categorías vivas", async (t) => {
  await withAdmin(t, async (h) => {
    const cat = await seedCategory(h, { imageUrl: "https://images.example.test/option.jpg" });
    const deleted = await seedCategory(h);
    okData(await h.commands.deleteCategory({ id: deleted.id }));
    const options = okData(await h.commands.listCategoryOptions(undefined)) as Array<{
      id: string;
      name: string;
      slug: string;
      imageUrl: string | null;
    }>;
    const found = options.find((option) => option.id === cat.id);
    assert.deepEqual(found, {
      id: cat.id,
      name: cat.name,
      slug: cat.slug,
      imageUrl: "https://images.example.test/option.jpg",
    });
    assert.equal(options.some((option) => option.id === deleted.id), false);
  });
});

// ---------------------------------------------------------------------------
// S2 — tipo de entrega inmutable y producto sin variante dummy
// ---------------------------------------------------------------------------

test("S2: createProduct persiste manual_fulfillment_type y Códigos/Cuentas nacen con una variante única", async (t) => {
  await withAdmin(t, async (h) => {
    for (const type of ["account_pool", "code_pool"] as const) {
      assert.equal(
        errorOf(
          await h.commands.createProduct({
            title: `Sin variante ${type}`,
            slug: `sin-var-${uniq()}`,
            manualFulfillmentType: type,
          }),
        ).code,
        VALIDATION_FAILED,
      );
      const created = await seedProduct(h, {
        manualFulfillmentType: type,
        initialVariant: {
          fulfillmentType: "manual_chat",
          pricing: { baseUsd: "5", markups: { boliviaClient: "20" } },
          costAmount: "5",
          costCurrency: "USD",
        },
      });
      assert.equal(created.manual_fulfillment_type, type);
      const variants = await h.c.query<{
        name: string;
        fulfillment_type: string;
        is_enabled: boolean;
        stock_quantity: number | null;
        position: number;
        price_base_mode: string; markup_bolivia_client_pct: string;
        price_base_usd: string | null;
        input_schema: unknown;
      }>(
        `SELECT name, fulfillment_type, is_enabled, stock_quantity, position,
                price_base_mode, markup_bolivia_client_pct::text, price_base_usd::text AS price_base_usd,
                input_schema
           FROM product_variants
          WHERE product_id = $1 AND deleted_at IS NULL`,
        [created.id],
      );
      assert.deepEqual(variants.rows, [
        {
          name: "Estándar",
          fulfillment_type: "manual_chat",
          is_enabled: false,
          stock_quantity: null,
          position: 0,
          price_base_mode: "manual", markup_bolivia_client_pct: "20.0000",
          price_base_usd: "5.00",
          input_schema: [],
        },
      ]);
    }

    const topup = await seedProduct(h, { manualFulfillmentType: "manual_topup" });
    assert.equal(topup.manual_fulfillment_type, "manual_topup");
    const topupVariants = await h.c.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM product_variants WHERE product_id = $1`,
      [topup.id],
    );
    assert.equal(topupVariants.rows[0].n, 0, "manual_topup sigue naciendo sin variantes");

    const legacy = await seedProduct(h);
    assert.equal(legacy.manual_fulfillment_type, null);
    const legacyVariants = await h.c.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM product_variants WHERE product_id = $1`,
      [legacy.id],
    );
    assert.equal(legacyVariants.rows[0].n, 0);
  });
});

test("S2: updateProduct rechaza cambiar manualFulfillmentType (mismo valor se acepta)", async (t) => {
  await withAdmin(t, async (h) => {
    const created = await seedProduct(h, { manualFulfillmentType: "manual_topup" });
    assert.equal(
      errorOf(await h.commands.updateProduct({ id: created.id, manualFulfillmentType: "account_pool" })).code,
      VALIDATION_FAILED,
    );
    assert.equal(
      errorOf(await h.commands.updateProduct({ id: created.id, manualFulfillmentType: null })).code,
      VALIDATION_FAILED,
    );
    const same = okData(
      await h.commands.updateProduct({
        id: created.id,
        manualFulfillmentType: "manual_topup",
        title: "Mismo tipo, otro título",
      }),
    ) as { manual_fulfillment_type: string | null; title: string };
    assert.equal(same.manual_fulfillment_type, "manual_topup");
    assert.equal(same.title, "Mismo tipo, otro título");

    const legacy = await seedProduct(h);
    assert.equal(
      errorOf(await h.commands.updateProduct({ id: legacy.id, manualFulfillmentType: "code_pool" })).code,
      VALIDATION_FAILED,
    );
    const legacyUpdated = okData(
      await h.commands.updateProduct({ id: legacy.id, title: "Legacy editado" }),
    ) as { manual_fulfillment_type: string | null; title: string };
    assert.equal(legacyUpdated.manual_fulfillment_type, null);
    assert.equal(legacyUpdated.title, "Legacy editado");
  });
});

test("S2: createVariant deriva fulfillment, nace deshabilitada y al final de la posición", async (t) => {
  await withAdmin(t, async (h) => {
    const topup = await seedProduct(h, { manualFulfillmentType: "manual_topup" });
    const v1 = okData(
      await h.commands.createVariant({ pricing: { baseUsd: "100" }, productId: topup.id, name: `V ${uniq()}` }),
    ) as Record<string, unknown>;
    assert.equal(v1.fulfillment_type, "manual_chat");
    assert.equal(v1.is_enabled, false);
    assert.equal(v1.position, 0);
    const v2 = okData(
      await h.commands.createVariant({ pricing: { baseUsd: "100" },
        productId: topup.id,
        name: `V ${uniq()}`,
        stockQuantity: 5,
      }),
    ) as Record<string, unknown>;
    assert.equal(v2.fulfillment_type, "manual_chat");
    assert.equal(v2.is_enabled, false);
    assert.equal(v2.position, 1);
    assert.equal(v2.stock_quantity, 5);

    for (const type of ["account_pool", "code_pool"] as const) {
      const product = await seedProduct(h, {
        manualFulfillmentType: type,
        initialVariant: { pricing: { baseUsd: "100" }, fulfillmentType: "manual_chat" },
      });
      // Tope heredado de un producto manual anterior a la elección de entrega.
      await h.c.query(`UPDATE product_variants SET stock_quantity = 3 WHERE product_id = $1`, [product.id]);
      assert.equal(
        errorOf(
          await h.commands.createVariant({ pricing: { baseUsd: "100" }, productId: product.id, name: `Extra ${uniq()}` }),
        ).code,
        "VARIANT_POLICY_VIOLATION",
        `${type} no admite una segunda variante`,
      );
      assert.equal(
        errorOf(
          await h.commands.createVariant({ pricing: { baseUsd: "100" },
            productId: product.id,
            name: `Extra ${uniq()}`,
            stockQuantity: 2,
          }),
        ).code,
        "VARIANT_POLICY_VIOLATION",
      );
      const listed = okData(await h.commands.listVariants({ productId: product.id })) as Array<{
        id: string;
        name: string;
        fulfillmentType: string;
        stockQuantity: number | null;
        isEnabled: boolean;
      }>;
      assert.equal(listed.length, 1);
      assert.equal(listed[0]!.name, "Estándar");
      assert.equal(listed[0]!.fulfillmentType, "manual_chat");
      assert.equal(listed[0]!.stockQuantity, 3);
      assert.equal(listed[0]!.isEnabled, false);
      const variantId = listed[0]!.id;

      assert.equal(
        errorOf(await h.commands.deleteVariant({ id: variantId })).code,
        "VARIANT_POLICY_VIOLATION",
      );
      assert.equal(
        errorOf(
          await h.commands.reorderVariants({ productId: product.id, variantIds: [variantId] }),
        ).code,
        "VARIANT_POLICY_VIOLATION",
      );
      const updated = okData(
        await h.commands.updateVariant({ id: variantId, stockQuantity: 0 }),
      ) as { stock_quantity: number | null };
      assert.equal(updated.stock_quantity, 0);
      const unlimited = okData(
        await h.commands.updateVariant({ id: variantId, stockQuantity: null }),
      ) as { stock_quantity: number | null };
      assert.equal(unlimited.stock_quantity, null, `${type} admite pasar a stock ilimitado`);
    }

    // Producto legado de Códigos/Cuentas: una own_stock edita precio; su stock sale solo de las unidades.
    const legacyPool = await seedProduct(h, {
      manualFulfillmentType: "code_pool",
      initialVariant: { pricing: { baseUsd: "100" }, fulfillmentType: "manual_chat" },
    });
    await h.c.query(
      `UPDATE product_variants SET fulfillment_type = 'own_stock', stock_quantity = NULL WHERE product_id = $1`,
      [legacyPool.id],
    );
    const legacyList = okData(await h.commands.listVariants({ productId: legacyPool.id })) as Array<{
      id: string;
      stockQuantity: number | null;
    }>;
    const legacyVariant = legacyList[0]!;
    const legacyEdited = okData(
      await h.commands.updateVariant({
        id: legacyVariant.id,
        pricing: { baseUsd: "55" },
      }),
    ) as { stock_quantity: number | null };
    assert.equal(legacyEdited.stock_quantity, null);
    assert.equal(
      errorOf(await h.commands.updateVariant({ id: legacyVariant.id, stockQuantity: 8 })).code,
      "VARIANT_POLICY_VIOLATION",
    );
    const legacyListed = okData(await h.commands.listVariants({ productId: legacyPool.id })) as Array<{
      id: string;
      stockQuantity: number | null;
      pricing: { baseMode: "manual" | "derived"; baseUsd: string | null } | null;
    }>;
    assert.equal(legacyListed[0]!.stockQuantity, null);
    assert.deepEqual([legacyListed[0]!.pricing?.baseMode, legacyListed[0]!.pricing?.baseUsd], ["manual", "55.00"]);
    assert.equal(
      errorOf(await h.commands.updateVariant({ id: legacyVariant.id, stockQuantity: null })).code,
      "VARIANT_POLICY_VIOLATION",
    );

    assert.equal(
      errorOf(
        await h.commands.createVariant({ pricing: { baseUsd: "100" }, productId: randomUUID(), name: "Nope" }),
      ).code,
      PRODUCT_NOT_FOUND,
    );

    const listed = okData(await h.commands.listVariants({ productId: topup.id })) as Array<{
      id: string;
      position: number;
    }>;
    assert.deepEqual(listed.map((variant) => variant.id), [v1.id, v2.id]);
  });
});

// ---------------------------------------------------------------------------
// S3 — costo USD y variantes: eliminar / reordenar
// ---------------------------------------------------------------------------

test("S3: createVariant y updateVariant rechazan costo BOB y aceptan USD", async (t) => {
  await withAdmin(t, async (h) => {
    const product = await seedProduct(h);
    assert.equal(
      errorOf(
        await h.commands.createVariant({ pricing: { baseUsd: "100" },
          productId: product.id,
          name: `V ${uniq()}`,
          costAmount: "5.0000",
          costCurrency: "BOB",
        }),
      ).code,
      VALIDATION_FAILED,
    );
    const created = okData(
      await h.commands.createVariant({ pricing: { baseUsd: "100" },
        productId: product.id,
        name: `V ${uniq()}`,
        costAmount: "5.0000",
        costCurrency: "USD",
        fulfillmentType: "own_stock",
      }),
    ) as { id: string; cost_currency: string };
    assert.equal(created.cost_currency, "USD");

    assert.equal(
      errorOf(
        await h.commands.updateVariant({ id: created.id, costAmount: "6.0000", costCurrency: "BOB" }),
      ).code,
      VALIDATION_FAILED,
    );
    const updated = okData(
      await h.commands.updateVariant({ id: created.id, costAmount: "6.0000", costCurrency: "USD" }),
    ) as { cost_amount: string; cost_currency: string };
    assert.equal(updated.cost_currency, "USD");
    assert.equal(updated.cost_amount, "6.0000");
  });
});

test("S2/S3: deleteVariant soft-delete y reorderVariants atómicos con rechazo de sets inválidos", async (t) => {
  await withAdmin(t, async (h) => {
    const product = await seedProduct(h);
    const makeVariant = async (): Promise<string> => {
      const data = okData(
        await h.commands.createVariant({ pricing: { baseUsd: "100" },
          productId: product.id,
          name: `V ${uniq()}`,
          fulfillmentType: "own_stock",
        }),
      ) as { id: string };
      return data.id;
    };
    const v1 = await makeVariant();
    const v2 = await makeVariant();
    const v3 = await makeVariant();

    const deleted = okData(await h.commands.deleteVariant({ id: v2 }));
    assert.deepEqual(deleted, { id: v2 });
    const row = await h.c.query<{ deleted_at: string | null }>(
      `SELECT deleted_at FROM product_variants WHERE id = $1`,
      [v2],
    );
    assert.ok(row.rows[0].deleted_at, "soft-delete conserva la fila");
    const listedAfterDelete = okData(await h.commands.listVariants({ productId: product.id })) as Array<{
      id: string;
    }>;
    assert.deepEqual(listedAfterDelete.map((variant) => variant.id), [v1, v3]);
    assert.equal(errorOf(await h.commands.deleteVariant({ id: v2 })).code, VARIANT_NOT_FOUND);
    assert.equal(errorOf(await h.commands.deleteVariant({ id: randomUUID() })).code, VARIANT_NOT_FOUND);

    const reordered = okData(
      await h.commands.reorderVariants({ productId: product.id, variantIds: [v3, v1] }),
    );
    assert.deepEqual(reordered, { productId: product.id, variantIds: [v3, v1] });
    const listedAfterReorder = okData(await h.commands.listVariants({ productId: product.id })) as Array<{
      id: string;
      position: number;
    }>;
    assert.deepEqual(
      listedAfterReorder.map(({ id, position }) => ({ id, position })),
      [
        { id: v3, position: 0 },
        { id: v1, position: 1 },
      ],
    );

    // Sets inválidos: duplicado, faltante, id ajeno (vivo de otro producto) y variable borrada.
    const otherProduct = await seedProduct(h);
    const foreign = okData(
      await h.commands.createVariant({ pricing: { baseUsd: "100" },
        productId: otherProduct.id,
        name: `Foreign ${uniq()}`,
        fulfillmentType: "own_stock",
      }),
    ) as { id: string };
    for (const variantIds of [
      [v3, v3],
      [v3],
      [v3, v1, foreign.id],
      [v3, v2],
    ]) {
      assert.equal(
        errorOf(await h.commands.reorderVariants({ productId: product.id, variantIds })).code,
        VALIDATION_FAILED,
        JSON.stringify(variantIds),
      );
    }
    const stillOrdered = await h.c.query<{ id: string; position: number }>(
      `SELECT id, position FROM product_variants
        WHERE product_id = $1 AND deleted_at IS NULL ORDER BY position`,
      [product.id],
    );
    assert.deepEqual(stillOrdered.rows, [
      { id: v3, position: 0 },
      { id: v1, position: 1 },
    ]);
    assert.equal(
      errorOf(
        await h.commands.reorderVariants({ productId: randomUUID(), variantIds: [v1] }),
      ).code,
      PRODUCT_NOT_FOUND,
    );

    const audits = await h.c.query<{ action: string; entity_type: string; entity_id: string }>(
      `SELECT action, entity_type, entity_id FROM audit_log
        WHERE actor_user_id = $1 AND action IN ('catalog.variant.delete', 'catalog.variant.reorder')
        ORDER BY id`,
      [h.adminId],
    );
    assert.deepEqual(audits.rows, [
      { action: "catalog.variant.delete", entity_type: "variant", entity_id: v2 },
      { action: "catalog.variant.reorder", entity_type: "variant", entity_id: product.id },
    ]);
  });
});

// ---------------------------------------------------------------------------
// S4 — input_schema a nivel producto
// ---------------------------------------------------------------------------

test("S4: inputSchema de producto manual_topup se normaliza, expone en DTO y valida en update", async (t) => {
  await withAdmin(t, async (h) => {
    const product = await seedProduct(h, {
      manualFulfillmentType: "manual_topup",
      inputSchema: [
        { key: "player_id", label: "  ID de jugador  ", required: true, type: "number" },
      ],
    });
    const stored = await h.c.query<{ input_schema: unknown }>(
      `SELECT input_schema FROM products WHERE id = $1`,
      [product.id],
    );
    assert.deepEqual(stored.rows[0].input_schema, [
      { key: "player_id", label: "ID de jugador", required: true, type: "number" },
    ]);

    const dto = okData(await h.commands.getProduct({ id: product.id })) as {
      inputSchema: unknown;
      buyerFieldsMode: string;
      provider: string | null;
    };
    assert.deepEqual(dto.inputSchema, [
      { key: "player_id", label: "ID de jugador", required: true, type: "number" },
    ]);
    assert.equal(dto.buyerFieldsMode, "manual_topup");
    assert.equal(dto.provider, null);

    const updated = okData(
      await h.commands.updateProduct({
        id: product.id,
        inputSchema: [{ key: "mail", label: " Correo ", required: false, type: "email" }],
      }),
    ) as { input_schema: unknown };
    assert.deepEqual(updated.input_schema, [
      { key: "mail", label: "Correo", required: false, type: "email" },
    ]);

    assert.equal(
      errorOf(
        await h.commands.updateProduct({
          id: product.id,
          inputSchema: [{ key: "BAD", label: "X", required: true }],
        }),
      ).code,
      INPUT_SCHEMA_INVALID,
    );
    const unchanged = await h.c.query<{ input_schema: unknown }>(
      `SELECT input_schema FROM products WHERE id = $1`,
      [product.id],
    );
    assert.deepEqual(unchanged.rows[0].input_schema, [
      { key: "mail", label: "Correo", required: false, type: "email" },
    ]);
  });
});

test("S4: account_pool/code_pool rechazan campos no vacíos y productos legacy solo admiten texto", async (t) => {
  await withAdmin(t, async (h) => {
    for (const type of ["account_pool", "code_pool"] as const) {
      assert.equal(
        errorOf(
          await h.commands.createProduct({
            title: `Bad ${type}`,
            slug: `bad-${type.replace(/_/g, "-")}-${uniq()}`,
            manualFulfillmentType: type,
            initialVariant: { pricing: { baseUsd: "100" }, fulfillmentType: "manual_chat" },
            inputSchema: [{ key: "uid", label: "ID", required: true }],
          }),
        ).code,
        INPUT_SCHEMA_INVALID,
      );
      const created = await seedProduct(h, {
        manualFulfillmentType: type,
        initialVariant: { pricing: { baseUsd: "100" }, fulfillmentType: "manual_chat" },
      });
      const row = await h.c.query<{ input_schema: unknown }>(
        `SELECT input_schema FROM products WHERE id = $1`,
        [created.id],
      );
      assert.deepEqual(row.rows[0].input_schema, []);
      assert.equal(
        errorOf(
          await h.commands.updateProduct({
            id: created.id,
            inputSchema: [{ key: "uid", label: "ID", required: true }],
          }),
        ).code,
        INPUT_SCHEMA_INVALID,
      );
      const dto = okData(await h.commands.getProduct({ id: created.id })) as {
        inputSchema: unknown;
        buyerFieldsMode: string;
      };
      assert.deepEqual(dto.inputSchema, []);
      assert.equal(dto.buyerFieldsMode, "none");
    }

    assert.equal(
      errorOf(
        await h.commands.createProduct({
          title: "Legacy numeric",
          slug: `legacy-num-${uniq()}`,
          inputSchema: [{ key: "amount", label: "Monto", required: true, type: "number" }],
        }),
      ).code,
      INPUT_SCHEMA_INVALID,
    );
    const legacy = okData(
      await h.commands.createProduct({
        title: `Legacy ${uniq()}`,
        slug: `legacy-${uniq()}`,
        inputSchema: [{ key: "uid", label: "ID", required: true }],
      }),
    ) as { id: string };
    const dto = okData(await h.commands.getProduct({ id: legacy.id })) as {
      inputSchema: unknown;
      buyerFieldsMode: string;
    };
    assert.deepEqual(dto.inputSchema, [{ key: "uid", label: "ID", required: true, type: "text" }]);
    assert.equal(dto.buyerFieldsMode, "none");
  });
});

test("S4: DTO expone provider de la primera variante viva y buyerFieldsMode provider solo para vemper", async (t) => {
  await withAdmin(t, async (h) => {
    const product = await seedProduct(h);
    const vemperProvider = await h.c.query<{ id: string }>(
      `INSERT INTO provider_variants (provider, external_price_id, cost) VALUES ('vemper', $1, 5) RETURNING id`,
      [`vemper-${uniq()}`],
    );
    await h.c.query(
      `INSERT INTO product_variants
         (product_id, name, fulfillment_type, provider_variant_id, price_mode, list_price, position, cost_amount, cost_currency)
       VALUES ($1, $2, 'provider_code', $3, 'commission', 0, 0, 5, 'USD')`,
      [product.id, `Vemper ${uniq()}`, vemperProvider.rows[0].id],
    );
    const withVemper = okData(await h.commands.getProduct({ id: product.id })) as {
      provider: string | null;
      buyerFieldsMode: string;
    };
    assert.equal(withVemper.provider, "vemper");
    assert.equal(withVemper.buyerFieldsMode, "provider");

    const zoneProduct = await seedProduct(h);
    const zoneProvider = await h.c.query<{ id: string }>(
      `INSERT INTO provider_variants (provider, external_price_id, cost) VALUES ('zonamovie', $1, 5) RETURNING id`,
      [`zone-${uniq()}`],
    );
    await h.c.query(
      `INSERT INTO product_variants
         (product_id, name, fulfillment_type, provider_variant_id, price_mode, list_price, position, cost_amount, cost_currency)
       VALUES ($1, $2, 'provider_code', $3, 'commission', 0, 0, 5, 'USD')`,
      [zoneProduct.id, `Zona ${uniq()}`, zoneProvider.rows[0].id],
    );
    const withZone = okData(await h.commands.getProduct({ id: zoneProduct.id })) as {
      provider: string | null;
      buyerFieldsMode: string;
    };
    assert.equal(withZone.provider, "zonamovie");
    assert.equal(withZone.buyerFieldsMode, "none");
  });
});

test("S1: product_categories otorga DELETE a los roles de app (el editor reemplaza vínculos)", { skip: !isHappyPathAvailable() }, async () => {
  const c = await testPool();
  const roles = await c.query<{ rolname: string }>(
    `SELECT rolname FROM pg_roles WHERE rolname = ANY($1::text[])`,
    [["playnex_app_prod", "playnex_app_qa"]],
  );
  for (const { rolname } of roles.rows) {
    const { rows } = await c.query<{ rw: boolean; del: boolean; trc: boolean }>(
      `SELECT has_table_privilege($1, 'public.product_categories', 'SELECT,INSERT,UPDATE') AS rw,
              has_table_privilege($1, 'public.product_categories', 'DELETE') AS del,
              has_table_privilege($1, 'public.product_categories', 'TRUNCATE') AS trc`,
      [rolname],
    );
    assert.equal(rows[0]!.rw, true, `${rolname} debe leer/escribir product_categories`);
    assert.equal(rows[0]!.del, true, `${rolname} necesita DELETE en product_categories`);
    assert.equal(rows[0]!.trc, false, `${rolname} no debe tener TRUNCATE en product_categories`);
  }
});
