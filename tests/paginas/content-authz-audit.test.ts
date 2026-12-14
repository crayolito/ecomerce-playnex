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
import {
  CATALOG_UNAVAILABLE,
  FORBIDDEN,
  PAGE_NOT_FOUND,
  UNAUTHENTICATED,
  VALIDATION_FAILED,
} from "../../src/lib/errors/codes.ts";
import { resetRateLimit } from "../../src/lib/rate-limit/memory-rate-limit.ts";
import type { SecurityEvent } from "../../src/lib/log/security-event.ts";
import type { SessionDTO } from "../../src/lib/session/types.ts";
import type { ActionResult, AdminDeps } from "../../src/features/admin/data/admin-mutation.ts";
import {
  contentPageCommands,
  signContentImageUpload,
} from "../../src/features/admin/data/content-pages-commands.ts";

const MATRIX = readFileSync("tests/admin/authz-matrix.test.ts", "utf8");
const CONTENT_ACTIONS = [
  "listContentPagesAction",
  "readContentPageAction",
  "readContentPageHistoryAction",
  "createContentPageAction",
  "saveContentPageDraftAction",
  "publishContentPageAction",
  "unpublishContentPageAction",
  "restoreContentPageVersionAction",
  "signContentImageUploadAction",
];

test("U-22 estático: authz-matrix cubre las 9 actions de páginas", () => {
  for (const action of CONTENT_ACTIONS) {
    assert.equal(MATRIX.includes(`"${action}"`), true, action);
  }
});

const NO_DB = {
  connect: async () => { throw new Error("no debe abrir conexión"); },
  query: async () => { throw new Error("no debe consultar BD"); },
} as unknown as AdminDeps["pool"];
const UUID = "11111111-1111-4111-8111-111111111111";

function payloads() {
  return {
    createPage: { title: "T", slug: "authz-t" },
    saveDraft: { id: UUID, title: "T", html: "<p>x</p>", expectedVersion: 1 },
    publish: { id: UUID, expectedVersion: 1 },
    unpublish: { id: UUID, expectedVersion: 1 },
    restore: { id: UUID, version: 1, expectedVersion: 2 },
    listPages: { page: 1 },
    readPage: { id: UUID },
    readPageHistory: { id: UUID, page: 1 },
  } as const;
}

test("U-22 authz fake: 9 commands sin sesión 401 y no-admin 403, con evento de seguridad y sin BD", async () => {
  for (const [session, code, eventName] of [
    [null, UNAUTHENTICATED, "authn_missing"],
    [{ userId: "u-customer", role: "customer" }, FORBIDDEN, "authz_denied"],
  ] as const) {
    const security: SecurityEvent[] = [];
    const deps: AdminDeps = {
      getSession: async () => session as SessionDTO | null,
      getIp: async () => "203.0.113.7",
      pool: NO_DB,
      invalidate: () => assert.fail("no debe invalidar"),
      securitySink: (event) => security.push(event),
    };
    const cmds = contentPageCommands(deps);
    const data = payloads();
    for (const name of Object.keys(data) as (keyof typeof data)[]) {
      const result = await cmds[name](data[name]);
      assert.equal(result.ok, false, name);
      if (!result.ok) assert.equal(result.error.code, code, name);
    }
    const signed = await signContentImageUpload(deps, {});
    assert.equal(signed.ok ? "" : signed.error.code, code);
    assert.equal(security.length, 9);
    assert.ok(security.every((event) => event.event === eventName));
    assert.ok(security.every((event) => event.ip === "203.0.113.7" && typeof event.at === "string"));
  }
});

test("U-22 mass assignment: strict rechaza campos sensibles/extras en todas las acciones", async () => {
  const security: SecurityEvent[] = [];
  const deps: AdminDeps = {
    getSession: async () => ({ userId: "u-admin", role: "admin" }),
    getIp: async () => "203.0.113.7",
    pool: NO_DB,
    invalidate: () => assert.fail("no debe invalidar"),
    securitySink: (event) => security.push(event),
  };
  const cmds = contentPageCommands(deps);
  const malicious: Array<[keyof ReturnType<typeof contentPageCommands>, Record<string, unknown>]> = [
    ["createPage", { title: "T", slug: "mass-a", status: "published", version: 9, publishedVersionId: UUID, createdBy: UUID, updatedBy: UUID, description: "x" }],
    ["saveDraft", { id: UUID, title: "T", html: "<p>x</p>", expectedVersion: 1, status: "published", version: 9 }],
    ["publish", { id: UUID, expectedVersion: 1, version: 9, publishedVersionId: UUID }],
    ["unpublish", { id: UUID, expectedVersion: 1, status: "draft", updatedBy: UUID }],
    ["restore", { id: UUID, version: 1, expectedVersion: 2, restoredFromVersion: 3, description: "x" }],
    ["listPages", { page: 1, limit: 1000, status: "published" }],
    ["readPage", { id: UUID, html: "<p>x</p>" }],
    ["readPageHistory", { id: UUID, page: 1, html: "<p>x</p>" }],
  ];
  for (const [name, raw] of malicious) {
    const result = await cmds[name](raw);
    assert.equal(result.ok, false, name);
    if (!result.ok) assert.equal(result.error.code, VALIDATION_FAILED, name);
  }
  const sign = await signContentImageUpload(deps, { apiSecret: "x", extra: 1 });
  assert.equal(sign.ok ? "" : sign.error.code, VALIDATION_FAILED);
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
      if (text === "BEGIN") return c.query("SAVEPOINT page_audit");
      if (text === "COMMIT") return c.query("RELEASE SAVEPOINT page_audit");
      if (text === "ROLLBACK") return c.query("ROLLBACK TO SAVEPOINT page_audit");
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
  c: PoolClient;
  adminId: string;
  commands: ReturnType<typeof contentPageCommands>;
  security: SecurityEvent[];
  deps: AdminDeps;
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
    const security: SecurityEvent[] = [];
    const deps: AdminDeps = {
      getSession: async () => ({ userId: adminId, role: "admin" }),
      getIp: async () => "203.0.113.7",
      pool: savepointPool(c),
      invalidate: () => {},
      securitySink: (event) => security.push(event),
    };
    await fn({ c, adminId, commands: contentPageCommands(deps), security, deps });
  });
}

test("U-22 PG real: exactamente 1 audit por action, metadata acotada sin HTML y sign sin secreto", async (t) => {
  const savedEnv = {
    CLOUDINARY_CLOUD_NAME: process.env.CLOUDINARY_CLOUD_NAME,
    CLOUDINARY_API_KEY: process.env.CLOUDINARY_API_KEY,
    CLOUDINARY_API_SECRET: process.env.CLOUDINARY_API_SECRET,
  };
  try {
    await withAdmin(t, async ({ c, adminId, commands, deps }) => {
      const slug = `audit-${randomUUID().slice(0, 8)}`;
      const created = await commands.createPage({ title: "Audit", slug });
      assert.ok(created.ok);
      const id = created.data.id;
      const saved = await commands.saveDraft({
        id,
        title: "Audit",
        html: `<p onclick="SENTINEL_ONCLICK">Hola<script>SENTINEL_SCRIPT</script></p>`,
        expectedVersion: 1,
      });
      assert.ok(saved.ok);
      assert.ok(await commands.publish({ id, expectedVersion: 2 }));
      assert.ok(await commands.unpublish({ id, expectedVersion: 2 }));
      assert.ok(await commands.restore({ id, version: 2, expectedVersion: 3 }));

      process.env.CLOUDINARY_CLOUD_NAME = "demo-cloud";
      process.env.CLOUDINARY_API_KEY = "123456";
      process.env.CLOUDINARY_API_SECRET = "test-secret";
      const signed = await signContentImageUpload(deps, {});
      assert.ok(signed.ok);

      const rows = await c.query<{
        action: string; before: Record<string, unknown> | null; after: Record<string, unknown> | null;
      }>(
        `SELECT action, before, after FROM audit_log
         WHERE actor_user_id = $1 AND action LIKE 'content.%' ORDER BY id`,
        [adminId],
      );
      assert.equal(rows.rows.length, 6);
      assert.deepEqual(
        rows.rows.map((row) => row.action).sort(),
        [
          "content.image.sign",
          "content.page.create",
          "content.page.publish",
          "content.page.restore",
          "content.page.save_draft",
          "content.page.unpublish",
        ],
      );
      const metaKeys = ["htmlBytes", "htmlSha256", "publishedVersion", "slug", "status", "title", "version"];
      for (const row of rows.rows) {
        if (row.action === "content.image.sign") continue;
        for (const meta of [row.before, row.after]) {
          if (meta === null) continue;
          assert.deepEqual(Object.keys(meta).sort(), metaKeys, row.action);
          assert.equal(typeof meta.htmlSha256, "string");
          assert.equal((meta.htmlSha256 as string).length, 64);
          assert.equal(typeof meta.htmlBytes, "number");
        }
      }
      const pageAudit = rows.rows.filter((row) => row.action !== "content.image.sign");
      const serialized = JSON.stringify(pageAudit);
      assert.equal(serialized.includes("SENTINEL"), false);
      assert.equal(serialized.includes("<p"), false);
      assert.equal(serialized.includes("script"), false);
      assert.equal(serialized.includes("Hola"), false);

      const signRow = rows.rows.find((row) => row.action === "content.image.sign")!;
      assert.equal(signRow.before, null);
      assert.ok(signRow.after);
      assert.equal("signature" in signRow.after, false);
      assert.equal("apiSecret" in signRow.after, false);
      assert.equal(JSON.stringify(signRow).includes("test-secret"), false);
      assert.equal(signRow.after.folder, "playnexstore/content");
    });
  } finally {
    for (const [key, value] of Object.entries(savedEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test("U-22 PG real: fallo de audit revierte create, unpublish y restore", async (t) => {
  await withAdmin(t, async ({ c, commands }) => {
    await c.query(`
      CREATE FUNCTION test_fail_content_audit() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'audit forzado'; END; $$ LANGUAGE plpgsql;
      CREATE TRIGGER trg_test_fail_content_audit BEFORE INSERT ON audit_log
        FOR EACH ROW EXECUTE FUNCTION test_fail_content_audit();`);
    const slug = `rollback-${randomUUID().slice(0, 8)}`;
    const failedCreate = await commands.createPage({ title: "T", slug });
    assert.equal(failedCreate.ok ? "" : failedCreate.error.code, CATALOG_UNAVAILABLE);
    assert.equal((await c.query(`SELECT 1 FROM content_pages WHERE slug = $1`, [slug])).rowCount, 0);
  });
  await withAdmin(t, async ({ c, adminId, commands }) => {
    const page = await commands.createPage({ title: "R", slug: `rollback2-${randomUUID().slice(0, 8)}` });
    assert.ok(page.ok);
    const id = page.data.id;
    assert.ok(await commands.saveDraft({ id, title: "R", html: "<p>v1</p>", expectedVersion: 1 }));
    assert.ok(await commands.publish({ id, expectedVersion: 2 }));
    assert.ok(await commands.saveDraft({ id, title: "R", html: "<p>v2</p>", expectedVersion: 2 }));
    await c.query(`
      CREATE FUNCTION test_fail_content_audit2() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'audit forzado'; END; $$ LANGUAGE plpgsql;
      CREATE TRIGGER trg_test_fail_content_audit2 BEFORE INSERT ON audit_log
        FOR EACH ROW EXECUTE FUNCTION test_fail_content_audit2();`);
    const failedUnpub = await commands.unpublish({ id, expectedVersion: 3 });
    assert.equal(failedUnpub.ok ? "" : failedUnpub.error.code, CATALOG_UNAVAILABLE);
    const failedRestore = await commands.restore({ id, version: 2, expectedVersion: 3 });
    assert.equal(failedRestore.ok ? "" : failedRestore.error.code, CATALOG_UNAVAILABLE);
    const row = await c.query<{ status: string; html: string; version: number }>(
      `SELECT status, html, version FROM content_pages WHERE id = $1`,
      [id],
    );
    assert.deepEqual(row.rows[0], { status: "published", html: "<p>v2</p>", version: 3 });
    const auditCount = await c.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM audit_log WHERE entity_id = $1 AND actor_user_id = $2`,
      [id, adminId],
    );
    assert.equal(auditCount.rows[0]!.n, 4, "create+save+publish+save, sin audits fallidos");
  });
});

test("U-22 PG real: IDOR de snapshot en restore — versión de otra página no se aplica", async (t) => {
  await withAdmin(t, async ({ c, commands }) => {
    const suffix = randomUUID().slice(0, 8);
    const a = await commands.createPage({ title: "A", slug: `idor-a-${suffix}` });
    const b = await commands.createPage({ title: "B", slug: `idor-b-${suffix}` });
    assert.ok(a.ok && b.ok);
    assert.ok(await commands.saveDraft({ id: b.data.id, title: "B", html: "<p>secreto B</p>", expectedVersion: 1 }));
    assert.ok(await commands.publish({ id: b.data.id, expectedVersion: 2 }));
    const stolen = await commands.restore({ id: a.data.id, version: 2, expectedVersion: 1 });
    assert.equal(stolen.ok ? "" : stolen.error.code, PAGE_NOT_FOUND);
    const row = await c.query<{ html: string; version: number }>(
      `SELECT html, version FROM content_pages WHERE id = $1`,
      [a.data.id],
    );
    assert.deepEqual(row.rows[0], { html: "", version: 1 });
  });
});
