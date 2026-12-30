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
import { catalogCommands } from "../../src/features/admin/data/catalog-admin-commands.ts";
import { productCreateSchema, productUpdateSchema } from "../../src/features/admin/data/catalog-schemas.ts";
import type { ActionResult, AdminDeps } from "../../src/features/admin/data/admin-mutation.ts";
import { resetRateLimit } from "../../src/lib/rate-limit/memory-rate-limit.ts";
import type { SessionDTO } from "../../src/lib/session/types.ts";
import { PRODUCT_DESCRIPTION_HTML_MAX_BYTES } from "../../src/lib/html/constants.ts";

const DRAWER = readFileSync("src/features/admin/components/admin-product-drawer.tsx", "utf8");
const SCHEMAS = readFileSync("src/features/admin/data/catalog-schemas.ts", "utf8");
const COMMANDS = readFileSync("src/features/admin/data/catalog-admin-commands.ts", "utf8");
const CREATE = readFileSync("src/features/admin/application/create-product.ts", "utf8");
const OPS = readFileSync("src/features/admin/data/catalog-admin-ops.ts", "utf8");

test("U-21 estático: esquemas strict con descriptionHtml, precheck y auditoría acotada", () => {
  assert.match(SCHEMAS, /descriptionHtml: z\.string\(\)\.max\(PRODUCT_DESCRIPTION_HTML_MAX_BYTES\)\.nullable\(\)/);
  assert.equal(productCreateSchema.safeParse({ title: "X", slug: "x", description: "plano" }).success, false);
  assert.equal(productUpdateSchema.safeParse({ id: randomUUID(), description: "plano" }).success, false);
  assert.equal(productCreateSchema.safeParse({ title: "X", slug: "x", descriptionHtml: "<b>Hola</b>" }).success, true);
  assert.match(COMMANDS, /assertHtmlBytesWithinLimit\(input, "descriptionHtml", PRODUCT_DESCRIPTION_HTML_MAX_BYTES\)/);
  assert.equal((COMMANDS.match(/assertHtmlBytesWithinLimit\(input, "descriptionHtml"/g) ?? []).length, 1);
  assert.match(CREATE, /\["descriptionHtml", [^\]]*\]\) \{\s+assertHtmlBytesWithinLimit\(input, field, PRODUCT_DESCRIPTION_HTML_MAX_BYTES\)/);
  assert.match(OPS, /descriptionAuditMeta/);
  assert.match(OPS, /htmlSha256: createHash\("sha256"\)/);
  assert.match(OPS, /version: null,\n\s+publishedVersion: null/);
  assert.match(OPS, /descriptionHtml: row\.description_html/);
});

test("U-21 estático: drawer usa HtmlEditor, aviso legacy, sin textarea de descripción ni server-only", () => {
  assert.match(DRAWER, /import \{ HtmlEditor \} from "\.\/html-editor"/);
  assert.match(DRAWER, /<HtmlEditor/);
  assert.match(DRAWER, /PRODUCT_DESCRIPTION_HTML_MAX_BYTES/);
  assert.match(DRAWER, /La descripción actual es texto simple; al guardar se mostrará con el formato del editor\./);
  assert.match(DRAWER, /descriptionHtml: row\.descriptionHtml/);
  assert.doesNotMatch(DRAWER, /<textarea[\s\S]{0,200}Descripción/);
  assert.doesNotMatch(DRAWER, /import "server-only"/);
  assert.doesNotMatch(DRAWER, /dangerouslySetInnerHTML/);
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

function errorOf(result: ActionResult<unknown>): { code: string } {
  assert.equal(result.ok, false, "se esperaba error");
  return (result as { ok: false; error: { code: string } }).error;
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

test("U-21 PG real: create/update sanitizan, derivan description plana y auditan sin HTML", async (t) => {
  await withAdmin(t, async ({ c, adminId, commands }) => {
    const slug = `prod-desc-${randomUUID().slice(0, 8)}`;
    const created = okData(
      await commands.createProduct({
        title: "Producto HTML",
        slug,
        status: "active",
        descriptionHtml: `<p onclick="SENTINEL_ONCLICK">Hola<script>SENTINEL_SCRIPT</script></p>`,
      }),
    ) as { id: string; description_html: string };
    const row1 = await c.query<{ description: string; description_html: string }>(
      `SELECT description, description_html FROM products WHERE id = $1`,
      [created.id],
    );
    assert.equal(row1.rows[0]!.description_html.includes("SENTINEL"), false);
    assert.equal(row1.rows[0]!.description_html.includes("onclick"), false);
    assert.match(row1.rows[0]!.description_html, /<p>Hola<\/p>/);
    assert.equal(row1.rows[0]!.description, "Hola");

    okData(await commands.updateProduct({ id: created.id, descriptionHtml: "<b>Hola</b>" }));
    const row2 = await c.query<{ description: string; description_html: string }>(
      `SELECT description, description_html FROM products WHERE id = $1`,
      [created.id],
    );
    assert.equal(row2.rows[0]!.description_html, "<b>Hola</b>");
    assert.equal(row2.rows[0]!.description, "Hola");

    const audit = await c.query<{ before: Record<string, unknown>; after: Record<string, unknown> }>(
      `SELECT before, after FROM audit_log
       WHERE action = 'catalog.product.update' AND entity_id = $1 AND actor_user_id = $2 ORDER BY id DESC LIMIT 1`,
      [created.id, adminId],
    );
    const { before, after } = audit.rows[0]!;
    assert.deepEqual(Object.keys(after).sort(), [
      "htmlBytes", "htmlSha256", "publishedVersion", "slug", "status", "title", "version",
    ]);
    assert.equal(after.version, null);
    assert.equal(after.publishedVersion, null);
    assert.equal(after.slug, slug);
    assert.equal(after.title, "Producto HTML");
    assert.equal(after.status, "active");
    assert.equal(typeof after.htmlSha256, "string");
    assert.equal((after.htmlSha256 as string).length, 64);
    assert.equal(after.htmlBytes, 11);
    assert.equal(JSON.stringify(audit.rows[0]).includes("<b>"), false);
    assert.notEqual(before.htmlSha256, after.htmlSha256);
    assert.equal(JSON.stringify(audit.rows[0]).includes("Hola"), false);
  });
});

test("U-21 PG real: límites 20.480/20.481, description rechazada y update sin descriptionHtml legacy", async (t) => {
  await withAdmin(t, async ({ c, commands }) => {
    const slug = `prod-limit-${randomUUID().slice(0, 8)}`;
    for (const bad of [
      { title: "X", slug: `${slug}-a`, description: "plano" },
      { title: "X", slug: `${slug}-b`, extra: 1 },
    ]) {
      assert.equal(errorOf(await commands.createProduct(bad)).code, "VALIDATION_FAILED");
    }
    const exact = "a".repeat(PRODUCT_DESCRIPTION_HTML_MAX_BYTES);
    const created = okData(await commands.createProduct({ title: "Límite", slug, descriptionHtml: exact })) as { id: string };
    const stored = await c.query<{ description_html: string }>(`SELECT description_html FROM products WHERE id = $1`, [created.id]);
    assert.equal(stored.rows[0]!.description_html.length, PRODUCT_DESCRIPTION_HTML_MAX_BYTES);

    const over = "a".repeat(PRODUCT_DESCRIPTION_HTML_MAX_BYTES + 1);
    assert.equal(errorOf(await commands.createProduct({ title: "Over", slug: `${slug}-over`, descriptionHtml: over })).code, "CONTENT_HTML_TOO_LARGE");
    assert.equal(errorOf(await commands.updateProduct({ id: created.id, descriptionHtml: over })).code, "CONTENT_HTML_TOO_LARGE");
    assert.equal(errorOf(await commands.updateProduct({ id: created.id, description: "no" })).code, "VALIDATION_FAILED");
    const unchanged = await c.query<{ description_html: string; description: string }>(
      `SELECT description_html, description FROM products WHERE id = $1`,
      [created.id],
    );
    assert.equal(unchanged.rows[0]!.description_html.length, PRODUCT_DESCRIPTION_HTML_MAX_BYTES);
    assert.equal(unchanged.rows[0]!.description, exact.slice(0, 5000));

    okData(await commands.updateProduct({ id: created.id, title: "Límite 2" }));
    const legacyRow = await c.query<{ description_html: string }>(`SELECT description_html FROM products WHERE id = $1`, [created.id]);
    assert.equal(legacyRow.rows[0]!.description_html.length, PRODUCT_DESCRIPTION_HTML_MAX_BYTES, "update sin descriptionHtml no la toca");
  });
});

test("U-21 PG real: listProducts incluye descriptionHtml y description plana", async (t) => {
  await withAdmin(t, async ({ commands }) => {
    const token = randomUUID().slice(0, 8);
    okData(
      await commands.createProduct({
        title: `Lista ${token}`,
        slug: `lista-${token}`,
        descriptionHtml: "<p><b>Hola</b> mundo</p>",
      }),
    );
    const page = okData(await commands.listProducts({ q: token })) as { items: Array<Record<string, unknown>> };
    const item = page.items.find((row) => row.slug === `lista-${token}`);
    assert.ok(item);
    assert.equal(item.descriptionHtml, "<p><b>Hola</b> mundo</p>");
    assert.equal(item.description, "Hola mundo");
    assert.ok(!("listPrice" in item));
  });
});
