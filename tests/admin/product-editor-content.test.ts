import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { after, test } from "node:test";
import type { Pool, PoolClient } from "pg";
import {
  ensureSchemaOnce,
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
  withTestTransaction,
} from "../../scripts/pg-test-harness.mjs";
import type { ActionResult, AdminDeps } from "../../src/features/admin/data/admin-mutation.ts";
import { catalogCommands } from "../../src/features/admin/data/catalog-admin-commands.ts";
import {
  productCreateSchema,
  productUpdateSchema,
} from "../../src/features/admin/data/catalog-schemas.ts";
import { signCloudinaryUpload } from "../../src/lib/cloudinary/sign-upload.ts";
import {
  CLOUDINARY_IMAGE_MAX_BYTES,
  CLOUDINARY_PRODUCT_FORMATS,
  PRODUCT_DESCRIPTION_HTML_MAX_BYTES,
} from "../../src/lib/html/constants.ts";
import { resetRateLimit } from "../../src/lib/rate-limit/memory-rate-limit.ts";
import type { SessionDTO } from "../../src/lib/session/types.ts";

const MIGRATION = readFileSync(
  "db/migrations/0039_productos_requisitos_instrucciones_html.sql",
  "utf8",
);

test("migración 0039: columnas HTML y títulos aditivas e idempotentes", () => {
  assert.match(MIGRATION, /ADD COLUMN IF NOT EXISTS requirements_html/);
  assert.match(MIGRATION, /ADD COLUMN IF NOT EXISTS requirements_title/);
  assert.match(MIGRATION, /ADD COLUMN IF NOT EXISTS instructions_html/);
  assert.match(MIGRATION, /ADD COLUMN IF NOT EXISTS instructions_title/);
  assert.match(MIGRATION, /octet_length\(requirements_html\) <= 20480/);
  assert.match(MIGRATION, /octet_length\(instructions_html\) <= 20480/);
  assert.match(MIGRATION, /DROP COLUMN IF EXISTS requirements_html/);
  assert.doesNotMatch(MIGRATION, /DROP COLUMN[^;]*requirements(?![_a-z])/);
});

test("schemas: requisitos/instrucciones HTML + títulos estrictos y acotados", () => {
  const ok = productCreateSchema.safeParse({
    title: "X",
    slug: "x",
    requirementsHtml: "<p>Req</p>",
    requirementsTitle: "Requisitos del producto",
    instructionsHtml: "<p>Inst</p>",
    instructionsTitle: "  Instrucciones  ",
  });
  assert.equal(ok.success, true);
  if (ok.success) {
    assert.equal(ok.data.instructionsTitle, "Instrucciones");
  }
  const emptyTitle = productCreateSchema.safeParse({
    title: "X",
    slug: "x",
    requirementsTitle: "   ",
  });
  assert.equal(emptyTitle.success, true);
  if (emptyTitle.success) assert.equal(emptyTitle.data.requirementsTitle, null);

  assert.equal(
    productCreateSchema.safeParse({
      title: "X",
      slug: "x",
      requirementsTitle: "a".repeat(121),
    }).success,
    false,
  );
  assert.equal(
    productCreateSchema.safeParse({
      title: "X",
      slug: "x",
      requirementsHtml: "a".repeat(PRODUCT_DESCRIPTION_HTML_MAX_BYTES + 1),
    }).success,
    false,
  );
  assert.equal(
    productCreateSchema.safeParse({
      title: "X",
      slug: "x",
      requirementsMarkdown: "# no",
    }).success,
    false,
  );
  assert.equal(
    productUpdateSchema.safeParse({
      id: randomUUID(),
      instructionsHtml: "<p>ok</p>",
      instructionsTitle: null,
    }).success,
    true,
  );
});

test("schema: manual fulfillment type is allowlisted on product creation", () => {
  for (const manualFulfillmentType of ["manual_topup", "provider_code"] as const) {
    const result = productCreateSchema.safeParse({
      title: "X",
      slug: "x",
      manualFulfillmentType,
    });
    assert.equal(result.success, manualFulfillmentType === "manual_topup");
  }

  for (const manualFulfillmentType of ["account_pool", "code_pool"] as const) {
    // Códigos/Cuentas exigen la variante única en el mismo alta, sin stock numérico.
    assert.equal(
      productCreateSchema.safeParse({
        title: "X",
        slug: "x",
        manualFulfillmentType,
      }).success,
      false,
    );
    assert.equal(
      productCreateSchema.safeParse({
        title: "X",
        slug: "x",
        manualFulfillmentType,
        initialVariant: { pricing: { baseUsd: "100" }, stockQuantity: -1 },
      }).success,
      false,
    );
    assert.equal(
      productCreateSchema.safeParse({
        title: "X",
        slug: "x",
        manualFulfillmentType,
        initialVariant: { pricing: { baseUsd: "100" }, stockQuantity: 1.5 },
      }).success,
      false,
    );
    const ok = productCreateSchema.safeParse({
      title: "X",
      slug: "x",
      manualFulfillmentType,
      initialVariant: {
        fulfillmentType: "manual_chat",
        pricing: { baseUsd: "10" },
        costAmount: "5",
        costCurrency: "USD",
      },
    });
    assert.equal(ok.success, true);
  }

  // initialVariant solo aplica a Códigos/Cuentas.
  assert.equal(
    productCreateSchema.safeParse({
      title: "X",
      slug: "x",
      manualFulfillmentType: "manual_topup",
      initialVariant: { pricing: { baseUsd: "100" }, fulfillmentType: "manual_chat" },
    }).success,
    false,
  );
  assert.equal(
    productCreateSchema.safeParse({
      title: "X",
      slug: "x",
      initialVariant: { pricing: { baseUsd: "100" }, fulfillmentType: "manual_chat" },
    }).success,
    false,
  );
});

test("sign-upload: sufijo products permitido y formatos de producto constantes", () => {
  const env: NodeJS.ProcessEnv = {
    NODE_ENV: "test",
    CLOUDINARY_CLOUD_NAME: "demo-cloud",
    CLOUDINARY_API_KEY: "demo-key",
    CLOUDINARY_API_SECRET: "demo-secret",
    CLOUDINARY_UPLOAD_FOLDER: "playnexstore",
  };
  const sig = signCloudinaryUpload(
    {
      folderSuffix: "products",
      allowedFormats: CLOUDINARY_PRODUCT_FORMATS,
      maxFileSize: CLOUDINARY_IMAGE_MAX_BYTES,
      timestamp: 1_700_000_000,
    },
    env,
  );
  assert.ok(sig);
  assert.equal(sig.folder, "playnexstore/products");
  assert.equal(sig.allowedFormats, "jpg,jpeg,png,webp,avif");
  assert.ok(!JSON.stringify(sig).includes("demo-secret"));
  assert.equal(CLOUDINARY_PRODUCT_FORMATS, "jpg,jpeg,png,webp,avif");
});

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

function okData<T>(result: ActionResult<T>): T {
  assert.equal(result.ok, true, JSON.stringify(result));
  return (result as { ok: true; data: T }).data;
}

function errorOf(result: ActionResult<unknown>): { code: string; fields?: Record<string, string[]> } {
  assert.equal(result.ok, false, "se esperaba error");
  return (result as { ok: false; error: { code: string; fields?: Record<string, string[]> } }).error;
}

type Harness = {
  c: PoolClient;
  adminId: string;
  commands: ReturnType<typeof catalogCommands>;
};

async function withAdmin(
  t: { skip: (reason?: string) => void },
  fn: (h: Harness) => Promise<void>,
): Promise<void> {
  if (!isHappyPathAvailable()) {
    t.skip("PG no disponible");
    return;
  }
  await withTestTransaction(await testPool(), async (c) => {
    const admin = await c.query<{ id: string }>(
      `INSERT INTO users (email, password_hash, role) VALUES ($1, 'x', 'admin') RETURNING id`,
      [`admin-${randomUUID()}@test.local`],
    );
    const adminId = admin.rows[0]!.id;
    resetRateLimit(`admin:mutation:${adminId}`);
    const session: SessionDTO = { userId: adminId, role: "admin" };
    const deps: AdminDeps = {
      getSession: async () => session,
      getIp: async () => "203.0.113.7",
      pool: savepointPool(c),
      invalidate: () => {},
      securitySink: () => {},
    };
    await fn({ c, adminId, commands: catalogCommands(deps) });
  });
}

test("S2 PG: Códigos/Cuentas nacen con su variante única manual_chat; manual_topup conserva su alta", { skip: !isHappyPathAvailable() }, async (t) => {
  await withAdmin(t, async ({ c, commands }) => {
    for (const type of ["account_pool", "code_pool"] as const) {
      const slug = `manual-${type.replace("_", "-")}-${randomUUID().slice(0, 8)}`;
      const created = okData(
        await commands.createProduct({
          title: `Manual ${type}`,
          slug,
          manualFulfillmentType: type,
          initialVariant: {
            fulfillmentType: "manual_chat",
            pricing: { baseUsd: "5", markups: { boliviaClient: "20" } },
            costAmount: "5",
            costCurrency: "USD",
          },
        }),
      ) as { id: string; manual_fulfillment_type: string | null };
      assert.equal(created.manual_fulfillment_type, type);

      const initialVariants = await c.query<{
        name: string;
        fulfillment_type: string;
        is_enabled: boolean;
        stock_quantity: number | null;
        position: number;
        price_client_bob_amount: string | null;
        price_base_mode: string; markup_bolivia_client_pct: string;
        price_base_usd: string | null;
      }>(
        `SELECT name, fulfillment_type, is_enabled, stock_quantity, position,
                price_client_bob_amount::text AS price_client_bob_amount,
                price_base_mode, markup_bolivia_client_pct::text,
                price_base_usd::text AS price_base_usd
           FROM product_variants
          WHERE product_id = $1::uuid AND deleted_at IS NULL`,
        [created.id],
      );
      assert.deepEqual(initialVariants.rows, [
        {
          name: "Estándar",
          fulfillment_type: "manual_chat",
          is_enabled: false,
          stock_quantity: null,
          position: 0,
          price_client_bob_amount: null,
          price_base_mode: "manual", markup_bolivia_client_pct: "20.0000",
          price_base_usd: "5.00",
        },
      ]);

      assert.equal(
        errorOf(
          await commands.createVariant({ pricing: { baseUsd: "100" }, productId: created.id, name: "Extra" }),
        ).code,
        "VARIANT_POLICY_VIOLATION",
        `${type} no crea una segunda variante`,
      );
      const variantId = (
        await c.query<{ id: string }>(
          `SELECT id FROM product_variants WHERE product_id = $1::uuid AND deleted_at IS NULL`,
          [created.id],
        )
      ).rows[0]!.id;
      assert.equal(
        errorOf(await commands.deleteVariant({ id: variantId })).code,
        "VARIANT_POLICY_VIOLATION",
      );
      assert.equal(
        errorOf(
          await commands.reorderVariants({ productId: created.id, variantIds: [variantId] }),
        ).code,
        "VARIANT_POLICY_VIOLATION",
      );
      // Tope heredado de un producto manual anterior a la elección de entrega.
      await c.query(`UPDATE product_variants SET stock_quantity = 7 WHERE id = $1::uuid`, [variantId]);
      const edited = okData(
        await commands.updateVariant({
          id: variantId,
          stockQuantity: 0,
          pricing: { baseUsd: "9.99" },
        }),
      ) as { stock_quantity: number | null; price_base_usd: string | null };
      assert.equal(edited.stock_quantity, 0);
      assert.equal(edited.price_base_usd, "9.99");
      const unlimited = okData(
        await commands.updateVariant({ id: variantId, stockQuantity: null }),
      ) as { stock_quantity: number | null };
      assert.equal(unlimited.stock_quantity, null);
    }

    const topup = okData(
      await commands.createProduct({
        title: "Recarga manual",
        slug: `manual-topup-${randomUUID().slice(0, 8)}`,
        manualFulfillmentType: "manual_topup",
      }),
    ) as { id: string };
    const initialTopup = await c.query(
      `SELECT id FROM product_variants WHERE product_id = $1::uuid AND deleted_at IS NULL`,
      [topup.id],
    );
    assert.equal(initialTopup.rowCount, 0, "manual_topup sigue naciendo sin variantes");

    okData(await commands.createVariant({ pricing: { baseUsd: "100" }, productId: topup.id, name: "Recarga 100" }));
    const topupVariants = await c.query<{
      name: string;
      fulfillment_type: string;
      is_enabled: boolean;
      stock_quantity: number | null;
      position: number;
    }>(
      `SELECT name, fulfillment_type, is_enabled, stock_quantity, position
         FROM product_variants
        WHERE product_id = $1::uuid AND deleted_at IS NULL
        ORDER BY position, created_at, id`,
      [topup.id],
    );
    assert.deepEqual(topupVariants.rows, [
      {
        name: "Recarga 100",
        fulfillment_type: "manual_chat",
        is_enabled: false,
        stock_quantity: null,
        position: 0,
      },
    ]);

    const legacy = okData(
      await commands.createProduct({
        title: "Manual legado",
        slug: `manual-legacy-${randomUUID().slice(0, 8)}`,
      }),
    );
    assert.equal(legacy.manual_fulfillment_type, null);
    assert.equal(typeof legacy.id, "string");
    if (typeof legacy.id !== "string") return;
    const legacyVariants = await c.query(
      `SELECT id FROM product_variants WHERE product_id = $1::uuid`,
      [legacy.id],
    );
    assert.equal(legacyVariants.rowCount, 0);
  });
});

test("S5 PG: updateVariant acepta stockQuantity numérico o null en variantes manual_topup", async (t) => {
  await withAdmin(t, async ({ commands }) => {
    const slug = `manual-topup-stock-${randomUUID().slice(0, 8)}`;
    const created = okData(
      await commands.createProduct({
        title: "Recarga con stock",
        slug,
        manualFulfillmentType: "manual_topup",
      }),
    ) as { id: string };
    const empty = okData(await commands.listVariants({ productId: created.id })) as Array<{
      id: string;
      fulfillmentType: string;
    }>;
    assert.equal(empty.length, 0);

    okData(await commands.createVariant({ pricing: { baseUsd: "100" }, productId: created.id, name: "Recarga" }));
    const variants = okData(await commands.listVariants({ productId: created.id })) as Array<{
      id: string;
      fulfillmentType: string;
    }>;
    assert.equal(variants.length, 1);
    const variant = variants[0]!;
    assert.equal(variant.fulfillmentType, "manual_chat");

    const withStock = okData(
      await commands.updateVariant({ id: variant.id, stockQuantity: 4 }),
    ) as { stock_quantity: number | null };
    assert.equal(withStock.stock_quantity, 4);

    const withoutLimit = okData(
      await commands.updateVariant({ id: variant.id, stockQuantity: null }),
    ) as { stock_quantity: number | null };
    assert.equal(withoutLimit.stock_quantity, null);
  });
});

test("T1 PG: crear/actualizar requisitos e instrucciones HTML deriva plano, sanea y audita sin HTML", async (t) => {
  await withAdmin(t, async ({ c, adminId, commands }) => {
    const slug = `prod-content-${randomUUID().slice(0, 8)}`;
    const created = okData(
      await commands.createProduct({
        title: "Producto contenido",
        slug,
        status: "active",
        requirementsHtml: `<p onclick="SENTINEL_REQ">Mayor de edad<script>SENTINEL_SCRIPT</script></p>`,
        requirementsTitle: "  Requisitos  ",
        instructionsHtml: "<h2>Canje</h2><ol><li>Paso uno</li></ol>",
        instructionsTitle: "",
      }),
    ) as {
      id: string;
      requirements: string | null;
      requirements_html: string | null;
      requirements_title: string | null;
      instructions: string | null;
      instructions_html: string | null;
      instructions_title: string | null;
    };

    assert.equal(created.requirements_html?.includes("SENTINEL"), false);
    assert.equal(created.requirements_html?.includes("onclick"), false);
    assert.match(created.requirements_html ?? "", /<p>Mayor de edad<\/p>/);
    assert.equal(created.requirements, "Mayor de edad");
    assert.equal(created.requirements_title, "Requisitos");
    assert.equal(created.instructions_html, "<h2>Canje</h2><ol><li>Paso uno</li></ol>");
    assert.equal(created.instructions, "Canje Paso uno");
    assert.equal(created.instructions_title, null);

    const audit = await c.query<{ after: Record<string, unknown> }>(
      `SELECT after FROM audit_log
       WHERE action = 'catalog.product.create' AND entity_id = $1 AND actor_user_id = $2
       ORDER BY id DESC LIMIT 1`,
      [created.id, adminId],
    );
    const after = audit.rows[0]!.after;
    assert.equal(JSON.stringify(after).includes("SENTINEL"), false);
    assert.equal(JSON.stringify(after).includes("<h2>"), false);
    assert.equal(after.requirementsHtmlSha256?.toString().length, 64);
    assert.equal(after.instructionsTitle, null);

    okData(
      await commands.updateProduct({
        id: created.id,
        instructionsHtml: "<p>Nueva instrucción</p>",
        instructionsTitle: "Cómo instalar",
      }),
    );
    const row = await c.query<{
      requirements_html: string | null;
      requirements_title: string | null;
      instructions: string | null;
      instructions_html: string | null;
      instructions_title: string | null;
    }>(
      `SELECT requirements_html, requirements_title, instructions, instructions_html, instructions_title
       FROM products WHERE id = $1`,
      [created.id],
    );
    assert.equal(row.rows[0]!.requirements_html, created.requirements_html, "update parcial no toca requisitos");
    assert.equal(row.rows[0]!.instructions_html, "<p>Nueva instrucción</p>");
    assert.equal(row.rows[0]!.instructions, "Nueva instrucción");
    assert.equal(row.rows[0]!.instructions_title, "Cómo instalar");

    // Producto legacy (solo texto plano) se conserva y la lista expone HTML/títulos null.
    const legacySlug = `prod-legacy-${randomUUID().slice(0, 8)}`;
    const legacy = await c.query<{ id: string }>(
      `INSERT INTO products (title, slug, requirements, instructions, status)
       VALUES ('Legacy', $1, 'Req plano', 'Inst plano', 'active') RETURNING id`,
      [legacySlug],
    );
    const page = okData(await commands.listProducts({ q: legacySlug })) as {
      items: Array<Record<string, unknown>>;
    };
    const legacyItem = page.items.find((item) => item.id === legacy.rows[0]!.id);
    assert.ok(legacyItem);
    assert.equal(legacyItem.requirements, "Req plano");
    assert.equal(legacyItem.instructions, "Inst plano");
    assert.equal(legacyItem.requirementsHtml, null);
    assert.equal(legacyItem.requirementsTitle, null);

    const listed = okData(await commands.listProducts({ q: "Producto contenido" })) as {
      items: Array<Record<string, unknown>>;
    };
    const item = listed.items.find((entry) => entry.id === created.id);
    assert.ok(item);
    assert.equal(item.requirementsHtml, created.requirements_html);
    assert.equal(item.requirementsTitle, "Requisitos");
    assert.equal(item.instructionsHtml, "<p>Nueva instrucción</p>");
    assert.equal(item.instructionsTitle, "Cómo instalar");
  });
});

test("T1 PG: update sin HTML y delete auditan metadatos acotados sin HTML crudo", async (t) => {
  await withAdmin(t, async ({ c, adminId, commands }) => {
    const slug = `prod-audit-meta-${randomUUID().slice(0, 8)}`;
    const created = okData(
      await commands.createProduct({
        title: "Producto auditado",
        slug,
        requirementsHtml: "<p>SENTINEL_REQ_REQUISITOS</p>",
        instructionsHtml: "<p>SENTINEL_INST_INSTRUCCIONES</p>",
      }),
    ) as { id: string };

    okData(await commands.updateProduct({ id: created.id, title: "Producto auditado 2" }));
    const updateAudit = await c.query<{ before: Record<string, unknown>; after: Record<string, unknown> }>(
      `SELECT before, after FROM audit_log
       WHERE action = 'catalog.product.update' AND entity_id = $1 AND actor_user_id = $2
       ORDER BY id DESC LIMIT 1`,
      [created.id, adminId],
    );
    const updateRow = updateAudit.rows[0]!;
    assert.equal(updateRow.after.title, "Producto auditado 2");
    assert.equal(JSON.stringify(updateRow).includes("SENTINEL"), false);
    assert.equal(JSON.stringify(updateRow).includes("<p>"), false);
    for (const meta of [updateRow.before, updateRow.after]) {
      const keys = Object.keys(meta);
      assert.equal(keys.some((key) => key.includes("_html")), false, `clave cruda filtrada: ${keys.join(",")}`);
      assert.equal(typeof meta.requirementsHtmlSha256, "string");
      assert.equal(typeof meta.instructionsHtmlSha256, "string");
      assert.equal(meta.requirementsTitle, null);
    }

    okData(await commands.deleteProduct({ id: created.id }));
    const deleteAudit = await c.query<{ before: Record<string, unknown>; after: Record<string, unknown> }>(
      `SELECT before, after FROM audit_log
       WHERE action = 'catalog.product.delete' AND entity_id = $1 AND actor_user_id = $2
       ORDER BY id DESC LIMIT 1`,
      [created.id, adminId],
    );
    const deleteRow = deleteAudit.rows[0]!;
    assert.equal(deleteRow.after.deleted, true);
    assert.equal(JSON.stringify(deleteRow).includes("SENTINEL"), false);
    assert.equal(JSON.stringify(deleteRow).includes("<p>"), false);
    assert.equal(Object.keys(deleteRow.before).some((key) => key.includes("_html")), false);
    assert.equal(typeof deleteRow.before.requirementsHtmlSha256, "string");
  });
});

test("T1 PG: límites y errores de HTML en requisitos/instrucciones", async (t) => {
  await withAdmin(t, async ({ c, commands }) => {
    const slug = `prod-content-limit-${randomUUID().slice(0, 8)}`;
    const over = "a".repeat(PRODUCT_DESCRIPTION_HTML_MAX_BYTES + 1);
    assert.equal(
      errorOf(await commands.createProduct({ title: "Over", slug, requirementsHtml: over })).code,
      "CONTENT_HTML_TOO_LARGE",
    );
    const created = okData(
      await commands.createProduct({ title: "Límite", slug, instructionsHtml: "<p>ok</p>" }),
    ) as { id: string };
    assert.equal(
      errorOf(await commands.updateProduct({ id: created.id, instructionsHtml: over })).code,
      "CONTENT_HTML_TOO_LARGE",
    );
    const row = await c.query<{ instructions_html: string | null }>(
      `SELECT instructions_html FROM products WHERE id = $1`,
      [created.id],
    );
    assert.equal(row.rows[0]!.instructions_html, "<p>ok</p>");
  });
});

test("T1 PG: listCategoryOptions recorre todas las páginas y excluye borradas", async (t) => {
  await withAdmin(t, async ({ c, commands }) => {
    const token = randomUUID().slice(0, 8);
    for (let i = 0; i < 23; i++) {
      await c.query(
        `INSERT INTO categories (name, slug, position, status) VALUES ($1, $2, $3, 'active')`,
        [`Cat opt ${token} ${String(i).padStart(2, "0")}`, `cat-opt-${token}-${i}`, i],
      );
    }
    await c.query(
      `INSERT INTO categories (name, slug, position, status, deleted_at)
       VALUES ($1, $2, 0, 'active', now())`,
      [`Cat borrada ${token}`, `cat-opt-del-${token}`],
    );
    const options = okData(await commands.listCategoryOptions(undefined)) as Array<{
      id: string;
      name: string;
    }>;
    const mine = options.filter((option) => option.name.includes(token));
    assert.equal(mine.length, 23);
    assert.equal(mine.some((option) => option.name.includes("Cat borrada")), false);
    assert.ok(mine.every((option) => Object.keys(option).sort().join(",") === "id,imageUrl,name,slug"));
    assert.deepEqual(mine.map((option) => option.name), [...mine.map((option) => option.name)].sort());
  });
});

test("T1 PG: signProductCoverUpload firma con carpeta products y audita", async (t) => {
  const keys = [
    "CLOUDINARY_CLOUD_NAME",
    "CLOUDINARY_API_KEY",
    "CLOUDINARY_API_SECRET",
    "CLOUDINARY_UPLOAD_FOLDER",
  ] as const;
  const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  process.env.CLOUDINARY_CLOUD_NAME = "demo-cloud";
  process.env.CLOUDINARY_API_KEY = "demo-key";
  process.env.CLOUDINARY_API_SECRET = "demo-secret";
  process.env.CLOUDINARY_UPLOAD_FOLDER = "playnexstore";
  try {
    await withAdmin(t, async ({ c, adminId, commands }) => {
      const signed = okData(
        await commands.signProductCoverUpload({}),
      ) as { cloudName: string; folder: string; signature: string; allowedFormats: string };
      assert.equal(signed.cloudName, "demo-cloud");
      assert.equal(signed.folder, "playnexstore/products");
      assert.equal(signed.allowedFormats, "jpg,jpeg,png,webp,avif");
      assert.ok(!JSON.stringify(signed).includes("demo-secret"));
      const audit = await c.query<{ action: string }>(
        `SELECT action FROM audit_log
         WHERE action = 'catalog.product.cover.sign' AND actor_user_id = $1`,
        [adminId],
      );
      assert.equal(audit.rowCount, 1);
    });
  } finally {
    for (const key of keys) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  }
});
