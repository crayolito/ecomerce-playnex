import assert from "node:assert/strict";
import { roleMarkups } from "../helpers/pricing-fixtures.ts";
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
  CATALOG_CONFLICT,
  ERROR_HTTP_STATUS,
  FORBIDDEN,
  INPUT_SCHEMA_INVALID,
  PRODUCT_NOT_FOUND,
  RATE_LIMITED,
  UNAUTHENTICATED,
  VALIDATION_FAILED,
  VARIANT_POLICY_VIOLATION,
} from "../../src/lib/errors/codes.ts";
import type { CatalogInvalidationKind } from "../../src/lib/cache/catalog-tags.ts";
import type { SecurityEvent } from "../../src/lib/log/security-event.ts";
import { resetRateLimit } from "../../src/lib/rate-limit/memory-rate-limit.ts";
import type { SessionDTO } from "../../src/lib/session/types.ts";
import {
  ADMIN_MUTATION_LIMIT,
  sanitizeIp,
  type ActionResult,
  type AdminDeps,
} from "../../src/features/admin/data/admin-mutation.ts";
import { catalogCommands, type CatalogCommands } from "../../src/features/admin/data/catalog-admin-commands.ts";
import { resolveUnitPrice } from "../../src/features/product-detail/lib/price-resolver.ts";

// ---------------------------------------------------------------------------
// Infra de test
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

const TEST_IP = "203.0.113.7";

type Harness = {
  commands: CatalogCommands;
  c: PoolClient;
  adminId: string;
  invalidations: CatalogInvalidationKind[];
  security: SecurityEvent[];
  setSession: (session: SessionDTO | null) => void;
  setIp: (ip: string | null) => void;
};

/**
 * El orquestador abre su propia TX (BEGIN/COMMIT/ROLLBACK). Dentro de la TX del test eso se traduce a
 * SAVEPOINT, para que un fallo revierta solo la mutación y el ROLLBACK final deje la BD intacta.
 */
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

async function seedUser(c: PoolClient, role: "admin" | "customer"): Promise<string> {
  const result = await c.query<{ id: string }>(
    `INSERT INTO users (email, password_hash, role) VALUES ($1, 'x', $2) RETURNING id`,
    [`${role}-${randomUUID()}@test.local`, role],
  );
  return result.rows[0].id;
}

async function withAdmin(t: { skip: (reason?: string) => void }, fn: (h: Harness) => Promise<void>): Promise<void> {
  if (!isHappyPathAvailable()) {
    console.log("ADMIN_CATALOG_PG_GATED: sin playnex_test");
    t.skip("playnex_test no disponible");
    return;
  }
  await withTestTransaction(await testPool(), async (c) => {
    const adminId = await seedUser(c, "admin");
    resetRateLimit(`admin:mutation:${adminId}`);
    let session: SessionDTO | null = { userId: adminId, role: "admin" };
    let ip: string | null = TEST_IP;
    const invalidations: CatalogInvalidationKind[] = [];
    const security: SecurityEvent[] = [];
    const deps: AdminDeps = {
      getSession: async () => session,
      getIp: async () => ip,
      pool: savepointPool(c),
      invalidate: (kind) => invalidations.push(kind),
      securitySink: (event) => security.push(event),
    };
    await fn({
      commands: catalogCommands(deps),
      c,
      adminId,
      invalidations,
      security,
      setSession: (next) => { session = next; },
      setIp: (next) => { ip = next; },
    });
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

async function auditRows(c: PoolClient, action: string, userId: string) {
  const result = await c.query<{
    action: string; entity_type: string; entity_id: string | null;
    before: Record<string, unknown> | null; after: Record<string, unknown> | null;
    ip: string | null; actor_type: string; actor_user_id: string;
  }>(
    `SELECT action, entity_type, entity_id, before, after, host(ip) AS ip, actor_type, actor_user_id
     FROM audit_log WHERE action = $1 AND actor_user_id = $2 ORDER BY id`,
    [action, userId],
  );
  return result.rows;
}

async function seedCategory(h: Harness): Promise<{ id: string; slug: string }> {
  const slug = `cat-${uniq()}`;
  const data = okData(await h.commands.createCategory({ name: `Cat ${slug}`, slug, icon: "gift" })) as { id: string };
  return { id: data.id, slug };
}

async function seedProduct(h: Harness): Promise<string> {
  const category = await seedCategory(h);
  const data = okData(
    await h.commands.createProduct({ title: `Prod ${uniq()}`, slug: `prod-${uniq()}`, categoryId: category.id, status: "active" }),
  ) as { id: string };
  return data.id;
}

// ---------------------------------------------------------------------------
// Sin BD: orquestador (authz → rate limit → validación), IP
// ---------------------------------------------------------------------------

const NO_DB_POOL = {
  connect: async () => { throw new Error("no debe abrir conexión"); },
  query: async () => { throw new Error("no debe consultar BD"); },
} as unknown as AdminDeps["pool"];

function noDbDeps(session: SessionDTO | null, security: SecurityEvent[] = []): AdminDeps {
  return {
    getSession: async () => session,
    getIp: async () => TEST_IP,
    pool: NO_DB_POOL,
    invalidate: () => assert.fail("no debe invalidar caché"),
    securitySink: (event) => security.push(event),
  };
}

const ALL_COMMANDS: Array<[name: keyof CatalogCommands, input: unknown]> = [
  ["createCategory", { name: "X", slug: "x" }],
  ["updateCategory", { id: randomUUID(), name: "X" }],
  ["deleteCategory", { id: randomUUID() }],
  ["listCategories", { page: 1 }],
  ["listCategoryOptions", undefined],
  ["createProduct", { title: "X", slug: "x" }],
  ["updateProduct", { id: randomUUID(), title: "X" }],
  ["deleteProduct", { id: randomUUID() }],
  ["setProductCover", { productId: randomUUID(), publicId: "a/b" }],
  ["selectProductProviderImage", { productId: randomUUID(), imageId: randomUUID() }],
  ["signProductCoverUpload", {}],
  ["importProductCoverFromUrl", { url: "https://example.com/a.jpg" }],
  ["listProducts", { page: 1 }],
  ["listProductProviderImages", { productId: randomUUID(), page: 1 }],
  ["createVariant", { pricing: { baseUsd: "100" }, productId: randomUUID(), name: "X", fulfillmentType: "own_stock" }],
  ["updateVariant", { id: randomUUID(), name: "X" }],
  ["deleteVariant", { id: randomUUID() }],
  ["reorderVariants", { productId: randomUUID(), variantIds: [randomUUID()] }],
  ["listVariants", { productId: randomUUID() }],
  ["updateSettings", { priceRoundingStep: "1.00" }],
  ["readSettings", undefined],
  ["publishFxRate", { rate: "6.96" }],
  ["listFxRates", undefined],
];

test("BFLA: sin sesión → UNAUTHENTICATED y no-admin → FORBIDDEN en TODOS los comandos, sin tocar BD ni caché", async () => {
  assert.equal(ERROR_HTTP_STATUS[UNAUTHENTICATED], 401);
  assert.equal(ERROR_HTTP_STATUS[FORBIDDEN], 403);

  const cases: Array<[SessionDTO | null, string, string]> = [
    [null, UNAUTHENTICATED, "authn_missing"],
    [{ userId: "u-customer", role: "customer" }, FORBIDDEN, "authz_denied"],
    [{ userId: "u-reseller", role: "reseller" }, FORBIDDEN, "authz_denied"],
  ];
  for (const [session, code, event] of cases) {
    const security: SecurityEvent[] = [];
    const commands = catalogCommands(noDbDeps(session, security));
    for (const [name, input] of ALL_COMMANDS) {
      const result = await (commands[name] as (raw: unknown) => Promise<ActionResult<unknown>>)(input);
      assert.equal(errorOf(result).code, code, `${String(name)} / ${session?.role ?? "guest"}`);
    }
    assert.equal(security.length, ALL_COMMANDS.length);
    assert.ok(security.every((e) => e.event === event && e.ip === TEST_IP && typeof e.at === "string"));
    assert.deepEqual([...new Set(security.map((e) => e.userId))], [session?.userId ?? null]);
  }
});

test("authz va antes que validar: un no-admin con input basura sigue viendo FORBIDDEN (no aprende el shape)", async () => {
  const commands = catalogCommands(noDbDeps({ userId: "u-customer", role: "customer" }));
  for (const garbage of [undefined, null, 42, {}, { evil: true }]) {
    assert.equal(errorOf(await commands.createVariant(garbage)).code, FORBIDDEN);
  }
});

test("rate limit: la mutación #31 del mismo admin en la ventana → RATE_LIMITED (429) y se registra el evento", async () => {
  assert.equal(ERROR_HTTP_STATUS[RATE_LIMITED], 429);
  const adminId = randomUUID();
  const otherAdmin = randomUUID();
  resetRateLimit(`admin:mutation:${adminId}`);
  resetRateLimit(`admin:mutation:${otherAdmin}`);
  const security: SecurityEvent[] = [];
  const clock = { now: () => new Date("2026-01-01T00:00:00Z") };
  const make = (userId: string) =>
    catalogCommands({ ...noDbDeps({ userId, role: "admin" }, security), clock });
  const commands = make(adminId);

  // Input inválido: valida y rechaza ANTES de abrir TX, pero igual cuenta contra el límite.
  for (let i = 0; i < ADMIN_MUTATION_LIMIT; i++) {
    assert.equal(errorOf(await commands.createCategory({})).code, VALIDATION_FAILED, `#${i + 1}`);
  }
  assert.equal(errorOf(await commands.createCategory({})).code, RATE_LIMITED);
  assert.equal(errorOf(await commands.publishFxRate({ rate: "6.96" })).code, RATE_LIMITED, "límite por admin, no por acción");
  assert.ok(security.some((e) => e.event === "rate_limited" && e.userId === adminId));

  // Otro admin no comparte el cupo.
  assert.equal(errorOf(await make(otherAdmin).createCategory({})).code, VALIDATION_FAILED);
  resetRateLimit(`admin:mutation:${adminId}`);
  resetRateLimit(`admin:mutation:${otherAdmin}`);
});

test("sanitizeIp: solo IPs válidas (primer valor de x-forwarded-for); basura → null", () => {
  assert.equal(sanitizeIp("203.0.113.7"), "203.0.113.7");
  assert.equal(sanitizeIp("203.0.113.7, 10.0.0.1"), "203.0.113.7");
  assert.equal(sanitizeIp("2001:db8::1"), "2001:db8::1");
  for (const bad of [null, undefined, "", "garbage", "1.2.3.4.5", "'; DROP TABLE audit_log;--"]) {
    assert.equal(sanitizeIp(bad), null, String(bad));
  }
});

// ---------------------------------------------------------------------------
// A1 / A2 con BD
// ---------------------------------------------------------------------------

test("A1: crear/editar/borrar (soft) categoría deja audit before/after con actor, entidad e IP", async (t) => {
  await withAdmin(t, async (h) => {
    const slug = `cat-${uniq()}`;
    const created = okData(await h.commands.createCategory({ name: `Nombre ${slug}`, slug, position: 3, icon: "gift" })) as Record<string, unknown>;
    assert.equal(created.status, "active");

    const updated = okData(await h.commands.updateCategory({ id: created.id, name: `Otro ${slug}`, status: "hidden" })) as Record<string, unknown>;
    assert.equal(updated.name, `Otro ${slug}`);

    okData(await h.commands.deleteCategory({ id: created.id }));
    const row = await h.c.query(`SELECT deleted_at FROM categories WHERE id = $1`, [created.id]);
    assert.ok(row.rows[0].deleted_at, "soft delete: la fila sigue");

    const [create] = await auditRows(h.c, "catalog.category.create", h.adminId);
    assert.deepEqual(
      [create.actor_type, create.entity_type, create.entity_id, create.ip, create.before],
      ["user", "category", created.id, TEST_IP, null],
    );
    assert.equal(create.after?.name, `Nombre ${slug}`);

    const [update] = await auditRows(h.c, "catalog.category.update", h.adminId);
    assert.equal(update.before?.name, `Nombre ${slug}`);
    assert.equal(update.after?.name, `Otro ${slug}`);
    assert.equal(update.before?.status, "active");
    assert.equal(update.after?.status, "hidden");

    const [del] = await auditRows(h.c, "catalog.category.delete", h.adminId);
    assert.equal(del.before?.slug, slug);
    assert.equal(del.after?.deleted, true);
    assert.deepEqual(h.invalidations, [], "categorías no invalidan precios");
  });
});

test("A1: slug duplicado → CATALOG_CONFLICT (409) sin audit ni residuo; borrada libera el slug; inexistente → 404", async (t) => {
  await withAdmin(t, async (h) => {
    const category = await seedCategory(h);
    const duplicate = errorOf(await h.commands.createCategory({ name: `Otra ${uniq()}`, slug: category.slug, icon: "gift" }));
    assert.equal(duplicate.code, CATALOG_CONFLICT);
    assert.equal(ERROR_HTTP_STATUS[CATALOG_CONFLICT], 409);
    assert.equal((await auditRows(h.c, "catalog.category.create", h.adminId)).length, 1, "solo el alta exitosa");

    okData(await h.commands.deleteCategory({ id: category.id }));
    okData(await h.commands.createCategory({ name: `Reuso ${uniq()}`, slug: category.slug, icon: "gift" }));

    assert.equal(errorOf(await h.commands.updateCategory({ id: randomUUID(), name: "X" })).code, "CATEGORY_NOT_FOUND");
    assert.equal(errorOf(await h.commands.deleteCategory({ id: category.id })).code, "CATEGORY_NOT_FOUND");
  });
});

test("A1/A2: allowlist estricta (campos extra, slug inválido, update vacío) → VALIDATION_FAILED; lista paginada", async (t) => {
  await withAdmin(t, async (h) => {
    for (const bad of [
      { name: "X", slug: "x", deleted_at: "2020-01-01" },
      { name: "X", slug: "Con Espacios" },
      { name: "", slug: "x" },
      { name: "X", slug: "x", position: -1 },
    ]) {
      assert.equal(errorOf(await h.commands.createCategory(bad)).code, VALIDATION_FAILED, JSON.stringify(bad));
    }
    const category = await seedCategory(h);
    assert.equal(errorOf(await h.commands.updateCategory({ id: category.id })).code, VALIDATION_FAILED, "update vacío");
    assert.equal(errorOf(await h.commands.createProduct({ title: "X", slug: "x", id: randomUUID() })).code, VALIDATION_FAILED);

    const page = okData(await h.commands.listCategories({ page: 1 })) as { items: unknown[]; pageSize: number; total: number; totalPages: number };
    assert.ok(page.total >= 1 && page.items.length >= 1);
    assert.ok(page.items.length <= page.pageSize);
    assert.equal(errorOf(await h.commands.listCategories({ page: 0 })).code, VALIDATION_FAILED);
    assert.equal(errorOf(await h.commands.listCategories({ page: 1, hack: 1 })).code, VALIDATION_FAILED);
  });
});

test("A2: producto con categoría válida; categoría borrada → CATEGORY_NOT_FOUND; cover por public_id sin borrar imágenes", async (t) => {
  await withAdmin(t, async (h) => {
    const category = await seedCategory(h);
    const product = okData(
      await h.commands.createProduct({ title: `P ${uniq()}`, slug: `p-${uniq()}`, categoryId: category.id }),
    ) as { id: string; status: string };
    assert.equal(product.status, "hidden", "nace oculto");

    okData(await h.commands.deleteCategory({ id: category.id }));
    assert.equal(
      errorOf(await h.commands.createProduct({ title: "Z", slug: `z-${uniq()}`, categoryId: category.id })).code,
      "CATEGORY_NOT_FOUND",
    );

    okData(await h.commands.setProductCover({ productId: product.id, publicId: "playnex/uno", version: 3, width: 800, height: 600, format: "jpg" }));
    const second = okData(await h.commands.setProductCover({ productId: product.id, publicId: "playnex/dos" })) as Record<string, unknown>;
    assert.equal(second.is_cover, true);

    const images = await h.c.query<{ public_id: string; is_cover: boolean }>(
      `SELECT public_id, is_cover FROM product_images WHERE product_id = $1 ORDER BY position`,
      [product.id],
    );
    assert.deepEqual(images.rows, [
      { public_id: "playnex/uno", is_cover: false },
      { public_id: "playnex/dos", is_cover: true },
    ]);
    const [, coverAudit] = await auditRows(h.c, "catalog.product.cover", h.adminId);
    assert.equal(coverAudit.before?.public_id, "playnex/uno");
    assert.equal(coverAudit.after?.public_id, "playnex/dos");

    assert.equal(errorOf(await h.commands.setProductCover({ productId: product.id, publicId: "../../etc" })).code, VALIDATION_FAILED);
  });
});

test("T3 provider image cover selection lists only product-owned images and preserves one cover", async (t) => {
  await withAdmin(t, async (h) => {
    const productId = await seedProduct(h);
    const otherProductId = await seedProduct(h);
    const sourceUrl = "https://images.example.test/provider-square.jpg";
    const sourceImage = await h.c.query<{ id: string }>(
      `INSERT INTO provider_product_images
         (provider, external_product_id, image_key, source_url, image_hash, image_public_id)
       VALUES ('centralone', $1, 'square', $2, $3, $4)
       RETURNING id`,
      [`external-${uniq()}`, sourceUrl, randomUUID().replaceAll("-", "").repeat(2), `provider/${randomUUID()}`],
    );
    const otherSourceImage = await h.c.query<{ id: string }>(
      `INSERT INTO provider_product_images
         (provider, external_product_id, image_key, source_url, image_hash, image_public_id)
       VALUES ('centralone', $1, 'square', $2, $3, $4)
       RETURNING id`,
      [`external-${uniq()}`, sourceUrl, randomUUID().replaceAll("-", "").repeat(2), `provider/${randomUUID()}`],
    );
    const currentCover = await h.c.query<{ id: string }>(
      `INSERT INTO product_images (product_id, public_id, is_cover)
       VALUES ($1, $2, true) RETURNING id`,
      [productId, `manual/${randomUUID()}`],
    );
    const providerCover = await h.c.query<{ id: string }>(
      `INSERT INTO product_images (product_id, public_id, provider_product_image_id)
       VALUES ($1, $2, $3) RETURNING id`,
      [productId, `provider/${randomUUID()}`, sourceImage.rows[0].id],
    );
    const otherCover = await h.c.query<{ id: string }>(
      `INSERT INTO product_images (product_id, public_id, provider_product_image_id)
       VALUES ($1, $2, $3) RETURNING id`,
      [otherProductId, `provider/${randomUUID()}`, otherSourceImage.rows[0].id],
    );

    const listed = okData(await h.commands.listProductProviderImages({ productId, page: 1 })) as {
      items: Array<{ id: string; imageKey: string; isCover: boolean; src: string | null }>;
      total: number;
    };
    assert.deepEqual(
      listed.items.map(({ id, imageKey, isCover }) => ({ id, imageKey, isCover })),
      [{
        id: providerCover.rows[0].id,
        imageKey: "square",
        isCover: false,
      }],
    );
    assert.equal(listed.total, 1);
    assert.equal("sourceUrl" in listed.items[0], false, "no expone la URL externa de origen");

    assert.equal(
      errorOf(await h.commands.selectProductProviderImage({ productId, imageId: otherCover.rows[0].id })).code,
      PRODUCT_NOT_FOUND,
      "no permite seleccionar una imagen asociada a otro producto",
    );
    assert.deepEqual(
      errorOf(await h.commands.listProductProviderImages({ productId, page: 1, extra: true })).code,
      VALIDATION_FAILED,
      "rechaza campos fuera de la allowlist",
    );
    const afterRejectedSelection = await h.c.query<{ id: string; is_cover: boolean }>(
      `SELECT id, is_cover FROM product_images WHERE product_id = $1 ORDER BY id`,
      [productId],
    );
    assert.deepEqual(
      afterRejectedSelection.rows.map((image) => ({ id: image.id, is_cover: image.is_cover })),
      [
        { id: currentCover.rows[0].id, is_cover: true },
        { id: providerCover.rows[0].id, is_cover: false },
      ].sort((a, b) => a.id.localeCompare(b.id)),
      "un rechazo no modifica ninguna imagen",
    );

    const selected = okData(
      await h.commands.selectProductProviderImage({ productId, imageId: providerCover.rows[0].id }),
    ) as { id: string; is_cover: boolean; provider_product_image_id: string };
    assert.equal(selected.id, providerCover.rows[0].id);
    assert.equal(selected.is_cover, true);
    assert.equal(selected.provider_product_image_id, sourceImage.rows[0].id);

    const images = await h.c.query<{ id: string; is_cover: boolean }>(
      `SELECT id, is_cover FROM product_images WHERE product_id = $1 ORDER BY id`,
      [productId],
    );
    assert.deepEqual(
      images.rows.map((image) => ({ id: image.id, is_cover: image.is_cover })),
      [
        { id: currentCover.rows[0].id, is_cover: false },
        { id: providerCover.rows[0].id, is_cover: true },
      ].sort((a, b) => a.id.localeCompare(b.id)),
      "selecciona la fila existente sin duplicarla y mantiene una única portada",
    );

    h.setSession(null);
    assert.equal(
      errorOf(await h.commands.listProductProviderImages({ productId, page: 1 })).code,
      UNAUTHENTICATED,
    );
    h.setSession({ userId: h.adminId, role: "customer" });
    assert.equal(
      errorOf(await h.commands.selectProductProviderImage({ productId, imageId: providerCover.rows[0].id })).code,
      FORBIDDEN,
    );
  });
});

test("T3 concurrent provider cover selections serialize and retain the one-cover invariant", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }

  const pool = await testPool();
  const provider = `race_${randomUUID().replaceAll("-", "").slice(0, 12)}`;
  const productId = randomUUID();
  const adminId = randomUUID();
  const sourceIds = [randomUUID(), randomUUID()];
  const imageIds = [randomUUID(), randomUUID()];
  const setup = await pool.connect();
  try {
    await setup.query(
      `INSERT INTO users (id, email, password_hash, role)
       VALUES ($1, $2, 'x', 'admin')`,
      [adminId, `admin-${adminId}@test.local`],
    );
    await setup.query(
      `INSERT INTO products (id, title, slug, status)
       VALUES ($1, 'Cover race test', $2, 'hidden')`,
      [productId, `cover-race-${productId}`],
    );
    for (const [index, sourceId] of sourceIds.entries()) {
      await setup.query(
        `INSERT INTO provider_product_images
           (id, provider, external_product_id, image_key, source_url)
         VALUES ($1, $2, $3, $4, $5)`,
        [
          sourceId,
          provider,
          `external-${index}-${productId}`,
          index === 0 ? "square" : "rectangular",
          `https://images.example.test/${index}.jpg`,
        ],
      );
      await setup.query(
        `INSERT INTO product_images (id, product_id, public_id, is_cover, provider_product_image_id)
         VALUES ($1, $2, $3, $4, $5)`,
        [imageIds[index], productId, `provider/${imageIds[index]}`, index === 0, sourceId],
      );
    }

    await Promise.all(imageIds.map(async (imageId) => {
      const connection = await pool.connect();
      const deps: AdminDeps = {
        getSession: async () => ({ userId: adminId, role: "admin" }),
        getIp: async () => TEST_IP,
        pool: savepointPool(connection),
        invalidate: () => assert.fail("selección de portada no invalida otros datos"),
        securitySink: () => {},
      };
      try {
        await connection.query("BEGIN");
        const selected = okData(
          await catalogCommands(deps).selectProductProviderImage({ productId, imageId }),
        ) as { id: string; is_cover: boolean };
        assert.equal(selected.id, imageId);
        assert.equal(selected.is_cover, true);
        const coverCount = await connection.query<{ count: string }>(
          `SELECT count(*) FILTER (WHERE is_cover)::text AS count
             FROM product_images WHERE product_id = $1`,
          [productId],
        );
        assert.equal(coverCount.rows[0].count, "1");
      } finally {
        await connection.query("ROLLBACK");
        connection.release();
      }
    }));
  } finally {
    setup.release();
    await pool.query(`DELETE FROM product_images WHERE product_id = $1`, [productId]);
    await pool.query(`DELETE FROM provider_product_images WHERE provider = $1`, [provider]);
    await pool.query(`DELETE FROM products WHERE id = $1`, [productId]);
    await pool.query(`DELETE FROM users WHERE id = $1`, [adminId]);
  }
});

// ---------------------------------------------------------------------------
// A3 variantes
// ---------------------------------------------------------------------------

/** State migration 0054 leaves for legacy derived variants; admin creation only takes a fixed base. */
async function tieToCost(c: PoolClient, id: string, pct: string) {
  await c.query(
    `UPDATE product_variants SET price_base_mode = 'derived', price_base_usd = NULL,
       markup_bolivia_client_pct = $2, markup_foreign_client_pct = $2 WHERE id = $1`,
    [id, pct],
  );
}

test("A3: crear con costo base USD — se guarda como costo, con sus recargos", async (t) => {
  await withAdmin(t, async (h) => {
    const productId = await seedProduct(h);
    const variant = okData(
      await h.commands.createVariant({
        productId,
        name: `V ${uniq()}`,
        fulfillmentType: "manual_chat",
        pricing: { baseUsd: "100.00", markups: roleMarkups("0", "10.5") },
        inputSchema: [{ key: "uid", label: "ID", required: true }],
      }),
    ) as Record<string, unknown>;

    assert.equal(variant.price_mode, "fixed");
    assert.equal(variant.is_enabled, false, "nace deshabilitada");
    assert.deepEqual(
      [variant.price_base_mode, variant.price_base_usd, variant.cost_amount, variant.cost_currency, variant.markup_bolivia_client_pct],
      ["derived", null, "100.0000", "USD", "0.0000"],
    );
    const bobLegacy = await h.c.query(
      `SELECT price_client_bob_mode, price_client_bob_amount,
              price_reseller_bob_mode, price_reseller_bob_amount
         FROM product_variants WHERE id = $1`,
      [variant.id],
    );
    assert.deepEqual(
      [bobLegacy.rows[0]!.price_client_bob_amount, bobLegacy.rows[0]!.price_reseller_bob_amount],
      [null, null],
      "los montos BOB no se escriben desde el admin",
    );
    assert.deepEqual(
      [variant.markup_bolivia_reseller_pct, variant.markup_foreign_reseller_pct],
      ["10.5000", "10.5000"],
    );
    const legacy = await h.c.query(`SELECT list_price::text AS list_price FROM product_variants WHERE id = $1`, [variant.id]);
    assert.equal(legacy.rows[0].list_price, "100.00", "list_price legado sigue al costo base");

    const [audit] = await auditRows(h.c, "catalog.variant.create", h.adminId);
    assert.equal(audit.before, null);
    assert.equal(audit.after?.cost_amount, "100.0000");
    assert.deepEqual(h.invalidations, ["price"]);
  });
});

test("A3: un slot derivado que trae `amount` (monto calculado) se rechaza; montos/márgenes mal formados también", async (t) => {
  await withAdmin(t, async (h) => {
    const productId = await seedProduct(h);
    const base = { productId, name: "V", fulfillmentType: "own_stock" };
    const rejected: unknown[] = [
      { ...base, pricing: { baseMode: "derived", markups: { boliviaClient: "20" }, baseUsd: "12.00" } },
      { ...base, pricing: { baseUsd: "12.00", marginPct: "20" } },
      { ...base, pricing: { baseUsd: "-1" } },
      { ...base, pricing: { baseUsd: "1.234" } },
      { ...base, pricing: { baseUsd: "1", markups: { boliviaClient: "abc" } } },
      { ...base, pricing: { baseMode: "free", baseUsd: "1" } },
      { ...base, pricing: { baseUsd: "1", otherSlot: "1" } },
      { ...base, slots: { clientBob: { mode: "manual", amount: "80.00" } } },
      { ...base, costAmount: "10.0000", pricing: { baseUsd: "12.00" } },
      { ...base, costAmount: "10.0000", costCurrency: "USD", pricing: { baseUsd: "12.00" } },
    ];
    for (const raw of rejected) {
      assert.equal(errorOf(await h.commands.createVariant(raw)).code, VALIDATION_FAILED, JSON.stringify(raw));
    }
    assert.deepEqual(h.invalidations, [], "un rechazo no invalida caché");
    assert.equal((await auditRows(h.c, "catalog.variant.create", h.adminId)).length, 0);
  });
});

test("A3: provider_*/commission/price_mode≠fixed → VARIANT_POLICY_VIOLATION (422), sin escribir nada", async (t) => {
  await withAdmin(t, async (h) => {
    const productId = await seedProduct(h);
    const base = { pricing: { baseUsd: "100" }, productId, name: `V ${uniq()}`, fulfillmentType: "own_stock" };
    const violations: unknown[] = [
      { ...base, providerVariantId: randomUUID() },
      { ...base, provider_variant_id: randomUUID() },
      { ...base, commissionPct: "5" },
      { ...base, commission_pct: "5" },
      { ...base, priceMode: "commission" },
      { ...base, price_mode: "commission" },
      { ...base, fulfillmentType: "provider_code" },
      { ...base, fulfillmentType: "provider_topup" },
    ];
    for (const raw of violations) {
      assert.equal(errorOf(await h.commands.createVariant(raw)).code, VARIANT_POLICY_VIOLATION, JSON.stringify(raw));
    }
    assert.equal(ERROR_HTTP_STATUS[VARIANT_POLICY_VIOLATION], 422);

    // price_mode fixed explícito es el único marcador permitido (y el único valor que existe).
    assert.equal(errorOf(await h.commands.createVariant({ ...base, priceMode: "fixed" })).code, VALIDATION_FAILED, "pasa la política, cae en allowlist");

    const rows = await h.c.query(`SELECT count(*)::int AS n FROM product_variants WHERE product_id = $1`, [productId]);
    assert.equal(rows.rows[0].n, 0);

    // Update: mismos campos prohibidos.
    const variant = okData(await h.commands.createVariant(base)) as { id: string };
    for (const raw of [{ id: variant.id, commissionPct: "1" }, { id: variant.id, providerVariantId: randomUUID() }]) {
      assert.equal(errorOf(await h.commands.updateVariant(raw)).code, VARIANT_POLICY_VIOLATION);
    }
  });
});

test("A3: editar campos de catálogo en una variante de proveedor; inexistente se rechaza", async (t) => {
  await withAdmin(t, async (h) => {
    const productId = await seedProduct(h);
    const provider = await h.c.query<{ id: string }>(
      `INSERT INTO provider_variants (provider, external_price_id, cost) VALUES ('centralone', $1, 5) RETURNING id`,
      [`ext-${uniq()}`],
    );
    const variant = await h.c.query<{ id: string }>(
      `INSERT INTO product_variants
         (product_id, name, fulfillment_type, provider_variant_id, price_mode, list_price, cost_amount, cost_currency)
       VALUES ($1, $2, 'provider_code', $3, 'commission', 1, 5, 'USD') RETURNING id`,
      [productId, `Prov ${uniq()}`, provider.rows[0].id],
    );
    okData(await h.commands.updateVariant({
      id: variant.rows[0].id,
      name: "Nombre de catálogo",
      position: 4,
      isEnabled: true,
    }));
    assert.equal(errorOf(await h.commands.updateVariant({ id: randomUUID(), name: "X" })).code, "VARIANT_NOT_FOUND");
    const row = await h.c.query(`SELECT name, position, is_enabled FROM product_variants WHERE id = $1`, [variant.rows[0].id]);
    assert.equal(row.rows[0].name, "Nombre de catálogo");
    assert.equal(row.rows[0].position, 4);
    assert.equal(row.rows[0].is_enabled, true);
  });
});

test("A3: input_schema inválido → INPUT_SCHEMA_INVALID (422); válido se guarda normalizado", async (t) => {
  await withAdmin(t, async (h) => {
    const productId = await seedProduct(h);
    const base = { productId, name: `V ${uniq()}`, fulfillmentType: "own_stock" };
    assert.equal(ERROR_HTTP_STATUS[INPUT_SCHEMA_INVALID], 422);
    for (const inputSchema of [
      [{ key: "uid", label: "A", required: true }, { key: "uid", label: "B", required: true }],
      [{ key: "BAD", label: "A", required: true }],
      "not-an-array",
      [{ key: "uid", label: "A", required: true, extra: 1 }],
    ]) {
      assert.equal(errorOf(await h.commands.createVariant({ pricing: { baseUsd: "100" }, ...base, inputSchema })).code, INPUT_SCHEMA_INVALID);
    }
    const ok = okData(
      await h.commands.createVariant({ pricing: { baseUsd: "100" }, ...base, inputSchema: [{ key: "uid", label: "  ID  ", required: true }] }),
    ) as { input_schema: unknown };
    assert.deepEqual(ok.input_schema, [{ key: "uid", label: "ID", required: true, type: "text" }]);
  });
});

test("A3: campos numéricos solo se guardan en la variante manual_topup", async (t) => {
  await withAdmin(t, async (h) => {
    const regularProductId = await seedProduct(h);
    const regularVariant = okData(
      await h.commands.createVariant({ pricing: { baseUsd: "100" },
        productId: regularProductId,
        name: `V ${uniq()}`,
        fulfillmentType: "own_stock",
      }),
    ) as { id: string };
    const numericSchema: Array<{
      key: string;
      label: string;
      required: boolean;
      type: "number";
    }> = [
      { key: "amount", label: "Monto", required: true, type: "number" },
    ];
    assert.equal(
      errorOf(await h.commands.updateVariant({
        id: regularVariant.id,
        inputSchema: numericSchema,
      })).code,
      INPUT_SCHEMA_INVALID,
    );

    const topupProductId = await seedProduct(h);
    const topupVariant = okData(
      await h.commands.createVariant({ pricing: { baseUsd: "100" },
        productId: topupProductId,
        name: `Topup ${uniq()}`,
        fulfillmentType: "manual_chat",
      }),
    ) as { id: string };
    await h.c.query(
      `UPDATE products SET manual_fulfillment_type = 'manual_topup' WHERE id = $1`,
      [topupProductId],
    );
    const withStock = okData(
      await h.commands.updateVariant({
        id: topupVariant.id,
        stockQuantity: 3,
      }),
    ) as { stock_quantity: number | null };
    assert.equal(withStock.stock_quantity, 3);
    const updated = okData(
      await h.commands.updateVariant({
        id: topupVariant.id,
        inputSchema: numericSchema,
      }),
    ) as { input_schema: unknown };
    assert.deepEqual(updated.input_schema, numericSchema);

    const listed = okData(
      await h.commands.listVariants({ productId: topupProductId }),
    ) as Array<{ inputSchema: unknown }>;
    assert.deepEqual(listed[0].inputSchema, numericSchema);
  });
});

test("A3 regression: updateVariant con inputSchema escribe el jsonb de la variante, nunca el id", async (t) => {
  await withAdmin(t, async (h) => {
    const productId = await seedProduct(h);
    const created = okData(
      await h.commands.createVariant({ pricing: { baseUsd: "100" },
        productId,
        name: `V ${uniq()}`,
        fulfillmentType: "own_stock",
        inputSchema: [{ key: "uid", label: "ID", required: true }],
      }),
    ) as { id: string; input_schema: unknown };

    // El cast a jsonb se arma tocando el placeholder dentro del SET: si se
    // escribiera un `$1` literal, Postgres recibiría el uuid en una columna
    // jsonb. El test fija ese contrato.
    const updated = okData(
      await h.commands.updateVariant({
        id: created.id,
        inputSchema: [{ key: "mail", label: "Correo", required: false }],
      }),
    ) as { id: string; input_schema: unknown };

    assert.equal(updated.id, created.id);
    assert.deepEqual(updated.input_schema, [{ key: "mail", label: "Correo", required: false, type: "text" }]);
  });
});

test("A3: listVariants expone inputSchema v1 de cada variante y arreglo vacío sin campos", async (t) => {
  await withAdmin(t, async (h) => {
    const productId = await seedProduct(h);
    const withFields = okData(
      await h.commands.createVariant({ pricing: { baseUsd: "100" },
        productId,
        name: `V ${uniq()}`,
        fulfillmentType: "manual_chat",
        inputSchema: [
          { key: "player_id", label: " ID de jugador ", required: true, type: "text", placeholder: "Ej: 123456" },
          { key: "server", label: "Servidor", required: false, type: "text" },
        ],
      }),
    ) as { id: string };
    const withoutFields = okData(
      await h.commands.createVariant({
        productId,
        name: `V ${uniq()}`,
        fulfillmentType: "own_stock",
        pricing: { baseUsd: "100" },
      }),
    ) as { id: string };
    // Legacy row that never had a price.
    await h.c.query(`UPDATE product_variants SET price_base_mode = 'manual' WHERE id = $1`, [withoutFields.id]);

    const variants = okData(await h.commands.listVariants({ productId })) as Array<{
      id: string;
      name: string;
      inputSchema: unknown;
      pricing: unknown;
    }>;
    assert.equal(variants.length, 2);
    const found = variants.find((variant) => variant.id === withFields.id);
    assert.deepEqual(found?.inputSchema, [
      { key: "player_id", label: "ID de jugador", required: true, type: "text", placeholder: "Ej: 123456" },
      { key: "server", label: "Servidor", required: false, type: "text" },
    ]);
    const empty = variants.find((variant) => variant.id === withoutFields.id);
    assert.deepEqual(empty?.inputSchema, []);
    assert.equal(typeof empty?.name, "string");
    assert.equal(empty?.pricing, null);
  });
});

test("A3: editar precios reemplaza costo base y recargos; el costo por separado se rechaza", async (t) => {
  await withAdmin(t, async (h) => {
    const productId = await seedProduct(h);
    const created = okData(
      await h.commands.createVariant({
        productId, name: `V ${uniq()}`, fulfillmentType: "own_stock",
        pricing: { baseUsd: "100.00" },
      }),
    ) as { id: string };

    const updated = okData(
      await h.commands.updateVariant({
        id: created.id, isEnabled: true,
        pricing: { baseUsd: "90.00", markups: roleMarkups("20", "0") },
      }),
    ) as Record<string, unknown>;
    assert.deepEqual(
      [updated.price_base_mode, updated.cost_amount, updated.markup_bolivia_client_pct, updated.is_enabled],
      ["derived", "90.0000", "20.0000", true],
    );
    const [audit] = await auditRows(h.c, "catalog.variant.update", h.adminId);
    assert.equal(audit.before?.cost_amount, "100.0000");
    assert.equal(audit.after?.cost_amount, "90.0000");

    for (const raw of [
      { id: created.id, costAmount: "10.0000" },
      { id: created.id, costCurrency: "USD" },
      { id: created.id, costAmount: "10.0000", costCurrency: "USD" },
      { id: created.id, costAmount: "10.0000", costCurrency: null },
    ]) {
      assert.equal(errorOf(await h.commands.updateVariant(raw)).code, VALIDATION_FAILED, JSON.stringify(raw));
    }
    assert.deepEqual(h.invalidations, ["price", "price"]);
  });
});

test("A3 + resolver: el derivado USD se calcula al leer (monto nunca guardado) y price_rounding_step legado no lo cambia", async (t) => {
  await withAdmin(t, async (h) => {
    const productId = await seedProduct(h);
    const variant = okData(
      await h.commands.createVariant({
        productId, name: `V ${uniq()}`, fulfillmentType: "own_stock", isEnabled: true,
        pricing: { baseUsd: "10.00" },
      }),
    ) as { id: string };
    await tieToCost(h.c, variant.id, "20");

    await h.c.query(`UPDATE store_settings SET price_rounding_step = 0.50`);
    const before = await resolveUnitPrice({ variantId: variant.id, session: null, currency: "USD", pool: h.c });
    assert.equal(before.amount, "12.00", "10 × 1.20 = 12.00");
    assert.equal(before.priceMode, "derived");

    okData(await h.commands.updateSettings({ priceRoundingStep: "5.00" }));
    const after = await resolveUnitPrice({ variantId: variant.id, session: null, currency: "USD", pool: h.c });
    assert.equal(after.amount, "12.00", "el step BOB legado no aplica a la base USD");

    const stored = await h.c.query(`SELECT price_base_usd FROM product_variants WHERE id = $1`, [variant.id]);
    assert.equal(stored.rows[0].price_base_usd, null, "el derivado jamás se persiste");

    const [audit] = await auditRows(h.c, "catalog.settings.update", h.adminId);
    assert.deepEqual([audit.before?.priceRoundingStep, audit.after?.priceRoundingStep], ["0.50", "5.00"]);
    assert.deepEqual(h.invalidations, ["price", "price"]);
  });
});

// ---------------------------------------------------------------------------
// A4 settings
// ---------------------------------------------------------------------------

test("AC-PRECIOS-2: allowlist de settings — precio, margen, comisión, descuento y TTL; valores inválidos se rechazan", async (t) => {
  await withAdmin(t, async (h) => {
    await h.c.query(
      `UPDATE store_settings SET price_rounding_step = 0.50, reseller_discount_pct = 0,
         min_margin_pct = 0, default_commission_pct = 0, reservation_ttl_minutes = 20`,
    );
    for (const raw of [
      { priceRoundingStep: "0" },
      { priceRoundingStep: "0.00" },
      { priceRoundingStep: "-1" },
      { priceRoundingStep: "1.234" },
      { priceRoundingStep: "abc" },
      { minMarginPct: "-1" },
      { minMarginPct: "1000.01" },
      { defaultCommissionPct: "1001" },
      { resellerDiscountPct: "100" },
      { resellerDiscountPct: "-1" },
      { reservationTtlMinutes: 0 },
      { reservationTtlMinutes: 1441 },
      { reservationTtlMinutes: 10.5 },
      { priceRoundingStep: "1.00", unknownField: "x" },
      {},
    ]) {
      assert.equal(errorOf(await h.commands.updateSettings(raw)).code, VALIDATION_FAILED, JSON.stringify(raw));
    }
    const settings = okData(await h.commands.readSettings()) as Record<string, unknown>;
    assert.deepEqual(settings, {
      priceRoundingStep: "0.50",
      minMarginPct: "0.00",
      defaultCommissionPct: "0.00",
      reservationTtlMinutes: 20,
    });
    assert.deepEqual(h.invalidations, []);
  });
});

test("AC-PRECIOS-2: cada perilla se persiste con audit before/after (parcial, sin pisar el resto)", async (t) => {
  await withAdmin(t, async (h) => {
    await h.c.query(
      `UPDATE store_settings SET price_rounding_step = 0.50, min_margin_pct = 0,
         default_commission_pct = 0, reseller_discount_pct = 0, reservation_ttl_minutes = 20`,
    );
    const after = okData(
      await h.commands.updateSettings({
        minMarginPct: "35.50",
        defaultCommissionPct: "18",
        reservationTtlMinutes: 45,
      }),
    ) as Record<string, unknown>;
    assert.equal(after.minMarginPct, "35.50");
    assert.equal(after.defaultCommissionPct, "18.00");
    assert.equal("resellerDiscountPct" in after, false);
    assert.equal(after.reservationTtlMinutes, 45);
    assert.equal(after.priceRoundingStep, "0.50", "un update parcial no pisa el step");

    const [audit] = await auditRows(h.c, "catalog.settings.update", h.adminId);
    assert.deepEqual(audit.before, {
      priceRoundingStep: "0.50",
      minMarginPct: "0.00",
      defaultCommissionPct: "0.00",
      reservationTtlMinutes: 20,
    });
    assert.equal((audit.after as Record<string, unknown>).reservationTtlMinutes, 45);
  });
});

test("AC-PRECIOS-1: en variante de proveedor se editan datos de catálogo y se protegen costo/moneda/stock", async (t) => {
  await withAdmin(t, async (h) => {
    const productId = await seedProduct(h);
    const provider = await h.c.query<{ id: string }>(
      `INSERT INTO provider_variants (provider, external_price_id, cost) VALUES ('centralone', $1, 5) RETURNING id`,
      [`ext-${uniq()}`],
    );
    const variant = await h.c.query<{ id: string }>(
      `INSERT INTO product_variants
         (product_id, name, fulfillment_type, provider_variant_id, price_mode, list_price, cost_amount, cost_currency)
       VALUES ($1, $2, 'provider_code', $3, 'commission', 1, 5, 'USD') RETURNING id`,
      [productId, `Prov ${uniq()}`, provider.rows[0].id],
    );
    const id = variant.rows[0].id;

    okData(
      await h.commands.updateVariant({
        id,
        name: "Nombre de catálogo",
        position: 7,
        isEnabled: true,
        pricing: { baseMode: "derived", markups: roleMarkups("0", "15") },
      }),
    );
    const row = await h.c.query<{
      name: string;
      position: number;
      is_enabled: boolean;
      amt: string | null;
      margin: string | null;
      cost: string;
      currency: string;
    }>(
      `SELECT name, position, is_enabled, price_base_usd::text AS amt,
              markup_foreign_reseller_pct::text AS margin, cost_amount::text AS cost,
              cost_currency AS currency
         FROM product_variants WHERE id = $1`,
      [id],
    );
    assert.equal(row.rows[0].name, "Nombre de catálogo");
    assert.equal(row.rows[0].position, 7);
    assert.equal(row.rows[0].is_enabled, true);
    assert.equal(row.rows[0].amt, null, "sin base fija: el precio sale del costo sincronizado");
    assert.equal(row.rows[0].margin, "15.0000");
    assert.equal(row.rows[0].cost, "5.0000", "el costo no se toca");
    assert.equal(row.rows[0].currency, "USD", "la moneda no se toca");

    for (const raw of [
      { id, pricing: { baseUsd: "0.01" } },
      { id, stockQuantity: 0 },
    ]) {
      assert.equal(errorOf(await h.commands.updateVariant(raw)).code, VARIANT_POLICY_VIOLATION, JSON.stringify(raw));
    }
    for (const costCurrency of ["USD", "BOB"]) {
      assert.equal(
        errorOf(await h.commands.updateVariant({ id, costAmount: "0.0001", costCurrency })).code,
        VALIDATION_FAILED,
        "el admin no manda costo por separado",
      );
    }
  });
});

test("provider variant inputSchema: Central One persists it; ZonaMovie rejects it and keeps it empty", async (t) => {
  await withAdmin(t, async (h) => {
    const productId = await seedProduct(h);
    const vemperProvider = await h.c.query<{ id: string }>(
      `INSERT INTO provider_variants (provider, external_price_id, cost) VALUES ('centralone', $1, 5) RETURNING id`,
      [`ext-centralone-${uniq()}`],
    );
    const vemperVariant = await h.c.query<{ id: string }>(
      `INSERT INTO product_variants
         (product_id, name, fulfillment_type, provider_variant_id, price_mode, list_price, cost_amount, cost_currency)
       VALUES ($1, $2, 'provider_code', $3, 'commission', 1, 5, 'USD') RETURNING id`,
      [productId, `Central One ${uniq()}`, vemperProvider.rows[0].id],
    );
    okData(
      await h.commands.updateVariant({
        id: vemperVariant.rows[0].id,
        inputSchema: [{ key: "account_email", label: " Account email ", required: true }],
      }),
    );
    const vemperRow = await h.c.query<{ input_schema: unknown }>(
      `SELECT input_schema FROM product_variants WHERE id = $1`,
      [vemperVariant.rows[0].id],
    );
    assert.deepEqual(vemperRow.rows[0].input_schema, [
      { key: "account_email", label: "Account email", required: true, type: "text" },
    ]);

    const zoneProvider = await h.c.query<{ id: string }>(
      `INSERT INTO provider_variants (provider, external_price_id, cost) VALUES ('zonamovie', $1, 5) RETURNING id`,
      [`ext-zone-${uniq()}`],
    );
    const zoneVariant = await h.c.query<{ id: string }>(
      `INSERT INTO product_variants
         (product_id, name, fulfillment_type, provider_variant_id, price_mode, list_price, cost_amount, cost_currency)
       VALUES ($1, $2, 'provider_code', $3, 'commission', 1, 5, 'USD') RETURNING id`,
      [productId, `ZonaMovie ${uniq()}`, zoneProvider.rows[0].id],
    );
    assert.equal(
      errorOf(
        await h.commands.updateVariant({
          id: zoneVariant.rows[0].id,
          inputSchema: [{ key: "account_email", label: "Account email", required: true }],
        }),
      ).code,
      VARIANT_POLICY_VIOLATION,
    );
    const zoneRow = await h.c.query<{ input_schema: unknown }>(
      `SELECT input_schema FROM product_variants WHERE id = $1`,
      [zoneVariant.rows[0].id],
    );
    assert.deepEqual(zoneRow.rows[0].input_schema, []);
  });
});

test("AC-PRECIOS-5: reseller_discount_pct no cambia el resolver; min_margin_pct solo evalúa slots manuales", async (t) => {
  await withAdmin(t, async (h) => {
    const productId = await seedProduct(h);
    const variant = okData(
      await h.commands.createVariant({
        productId, name: `V ${uniq()}`, fulfillmentType: "own_stock", isEnabled: true,
        pricing: { baseUsd: "80.00" },
      }),
    ) as { id: string };
    // Fixed base left from the old model: the only mode the minimum margin applies to.
    await h.c.query(
      `UPDATE product_variants SET price_base_mode = 'manual', price_base_usd = 80, cost_amount = 10 WHERE id = $1`,
      [variant.id],
    );
    // One mode per variant now: the cost-tied client price lives in a second variant.
    const tied = okData(
      await h.commands.createVariant({
        productId, name: `V ${uniq()}`, fulfillmentType: "own_stock", isEnabled: true,
        pricing: { baseUsd: "10.00" },
      }),
    ) as { id: string };
    await tieToCost(h.c, tied.id, "1");
    await h.c.query(`UPDATE store_settings SET price_rounding_step = 0.50, reseller_discount_pct = 0, min_margin_pct = 0`);

    const read = async () => ({
      client: (await resolveUnitPrice({ variantId: tied.id, session: null, currency: "USD", pool: h.c })).amount,
      reseller: (await resolveUnitPrice({ variantId: variant.id, session: { userId: "r", role: "reseller" }, currency: "USD", pool: h.c })).amount,
    });
    const baseline = await read();
    assert.deepEqual(baseline, { client: "10.10", reseller: "80.00" });

    await h.c.query(`UPDATE store_settings SET reseller_discount_pct = 50, min_margin_pct = 90`);
    assert.deepEqual(await read(), baseline, "sin descuento reseller% ni piso min_margin%");
  });
});

test("A4: updateSettings registra audit con actor y reseller%/min_margin% quedan intactos", async (t) => {
  await withAdmin(t, async (h) => {
    await h.c.query(`UPDATE store_settings SET reseller_discount_pct = 7, min_margin_pct = 9`);
    okData(await h.commands.updateSettings({ priceRoundingStep: "2.50" }));
    const row = await h.c.query(
      `SELECT price_rounding_step::text AS step, reseller_discount_pct::text AS r, min_margin_pct::text AS m, updated_by
       FROM store_settings`,
    );
    assert.deepEqual(
      [row.rows[0].step, row.rows[0].r, row.rows[0].m, row.rows[0].updated_by],
      ["2.50", "7.00", "9.00", h.adminId],
    );
    assert.equal((await auditRows(h.c, "catalog.settings.update", h.adminId)).length, 1);
  });
});

// ---------------------------------------------------------------------------
// A-FX
// ---------------------------------------------------------------------------

test("A-FX: publicar inserta USD→BOB, audit con tasa previa y nueva, invalida fx; inválidos se rechazan", async (t) => {
  await withAdmin(t, async (h) => {
    for (const rate of ["0", "0.000000", "-1", "1e3", "abc", "", "1.1234567", "123456789"]) {
      assert.equal(errorOf(await h.commands.publishFxRate({ rate })).code, VALIDATION_FAILED, `rate=${rate}`);
    }
    for (const raw of [{}, { rate: "6.96", base: "EUR" }, { rate: 6.96 }, { rate: "6.96", note: "" }]) {
      assert.equal(errorOf(await h.commands.publishFxRate(raw)).code, VALIDATION_FAILED, JSON.stringify(raw));
    }
    assert.deepEqual(h.invalidations, []);

    const first = okData(await h.commands.publishFxRate({ rate: "6.96", note: "oficial" })) as { id: string; rate: string };
    assert.equal(first.rate, "6.960000");
    const row = await h.c.query(
      `SELECT base_currency, quote_currency, created_by, note FROM exchange_rates WHERE id = $1`,
      [first.id],
    );
    assert.deepEqual(row.rows[0], { base_currency: "USD", quote_currency: "BOB", created_by: h.adminId, note: "oficial" });

    const [audit] = await auditRows(h.c, "catalog.fx.publish", h.adminId);
    assert.equal(audit.entity_id, first.id);
    assert.equal(audit.after?.rate, "6.960000");
    assert.deepEqual(h.invalidations, ["fx"]);
  });
});

test("A-FX: append-only (UPDATE/DELETE prohibidos por trigger) y la siguiente lectura usa la tasa nueva", async (t) => {
  await withAdmin(t, async (h) => {
    const productId = await seedProduct(h);
    const variant = okData(
      await h.commands.createVariant({
        productId, name: `V ${uniq()}`, fulfillmentType: "own_stock", isEnabled: true,
        pricing: { baseUsd: "696.00" },
      }),
    ) as { id: string };
    await tieToCost(h.c, variant.id, "0");
    await h.c.query(`UPDATE product_variants SET cost_currency = 'BOB' WHERE id = $1`, [variant.id]);
    await h.c.query(`UPDATE store_settings SET price_rounding_step = 0.50`);

    const first = okData(await h.commands.publishFxRate({ rate: "6.96" })) as { id: string };
    assert.equal(
      (await resolveUnitPrice({ variantId: variant.id, session: null, currency: "USD", pool: h.c })).amount,
      "100.00",
    );

    // El trigger prohíbe mutar la fila publicada.
    for (const sql of [`UPDATE exchange_rates SET rate = 1 WHERE id = $1`, `DELETE FROM exchange_rates WHERE id = $1`]) {
      await h.c.query("SAVEPOINT fx_guard");
      await assert.rejects(h.c.query(sql, [first.id]));
      await h.c.query("ROLLBACK TO SAVEPOINT fx_guard");
    }

    // now() es constante dentro de la TX: se retrasa la primera para que la segunda sea "la última".
    await h.c.query(`ALTER TABLE exchange_rates DISABLE TRIGGER trg_exchange_rates_append_only`);
    await h.c.query(`UPDATE exchange_rates SET created_at = created_at - interval '1 hour' WHERE id = $1`, [first.id]);
    await h.c.query(`ALTER TABLE exchange_rates ENABLE TRIGGER trg_exchange_rates_append_only`);

    okData(await h.commands.publishFxRate({ rate: "7.00" }));
    assert.equal(
      (await resolveUnitPrice({ variantId: variant.id, session: null, currency: "USD", pool: h.c })).amount,
      "99.43",
      "696/7.00 = 99.43 → half-up al centavo (USD no usa el step BOB; D8)",
    );
    const history = okData(await h.commands.listFxRates()) as Array<{ rate: string }>;
    assert.deepEqual(history.slice(0, 2).map((r) => r.rate), ["7.000000", "6.960000"]);
    assert.deepEqual(h.invalidations, ["price", "fx", "fx"], "alta de variante (price) + dos publicaciones de tasa (fx)");
  });
});

test("authz real contra BD: un customer con sesión no muta ni deja audit; un admin sí", async (t) => {
  await withAdmin(t, async (h) => {
    const customerId = await seedUser(h.c, "customer");
    h.setSession({ userId: customerId, role: "customer" });
    const before = await h.c.query(`SELECT count(*)::int AS n FROM categories`);

    const denied = await h.commands.createCategory({ name: "Hack", slug: `hack-${uniq()}` });
    assert.equal(errorOf(denied).code, FORBIDDEN);
    assert.deepEqual(h.security.map((e) => [e.event, e.userId]), [["authz_denied", customerId]]);

    const after = await h.c.query(`SELECT count(*)::int AS n FROM categories`);
    assert.equal(after.rows[0].n, before.rows[0].n);
    const audits = await h.c.query(`SELECT count(*)::int AS n FROM audit_log WHERE actor_user_id = $1`, [customerId]);
    assert.equal(audits.rows[0].n, 0);

    h.setSession({ userId: h.adminId, role: "admin" });
    h.setIp("garbage");
    okData(await h.commands.createCategory({ name: `Ok ${uniq()}`, slug: `ok-${uniq()}`, icon: "gift" }));
    const [row] = await auditRows(h.c, "catalog.category.create", h.adminId);
    assert.equal(row.ip, null, "IP inválida no entra al audit");
  });
});
