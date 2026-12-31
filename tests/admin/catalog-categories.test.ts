/**
 * Categorías admin: schemas + create/list con description e imageUrl (S2/S4).
 */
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
import { catalogCommands } from "../../src/features/admin/data/catalog-admin-commands.ts";
import type { CategoryRowDTO } from "../../src/features/admin/data/catalog-admin-ops.ts";
import type { AdminDeps } from "../../src/features/admin/data/admin-mutation.ts";
import {
  categoryCreateSchema,
  categoryUpdateSchema,
} from "../../src/features/admin/data/catalog-schemas.ts";
import type { SessionDTO } from "../../src/lib/session/types.ts";

const available = isHappyPathAvailable();
let sharedPool: Pool | null = null;

async function testPool(): Promise<Pool> {
  if (!sharedPool) {
    const url = resolveTestDatabaseUrl();
    assert.ok(url);
    ensureSchemaOnce(url);
    sharedPool = await openHarnessPool(url);
  }
  return sharedPool;
}

after(async () => {
  if (sharedPool) await sharedPool.end();
});

/** Mutaciones abren TX propia: dentro del test se traduce a SAVEPOINT. */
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

function depsFor(client: PoolClient, session: SessionDTO | null): AdminDeps {
  return {
    getSession: async () => session,
    getIp: async () => "203.0.113.7",
    pool: savepointPool(client),
    invalidate: () => {},
    securitySink: () => {},
  };
}

async function seedAdmin(c: PoolClient): Promise<SessionDTO> {
  const userId = randomUUID();
  await c.query(`INSERT INTO users (id, email, password_hash, role) VALUES ($1, $2, 'x', 'admin')`, [
    userId,
    `admin-${userId}@test.local`,
  ]);
  return { userId, role: "admin" };
}

test("categoryCreateSchema acepta description e imageUrl https; rechaza http y campos extra", () => {
  const ok = categoryCreateSchema.safeParse({
    name: "Gift Cards",
    slug: "gift-cards",
    description: "  Tarjetas digitales  ",
    imageUrl: "https://res.cloudinary.com/demo/image/upload/v1/cat.png",
    imagePublicId: "playnexstore/content/cat",
    icon: "gift",
  });
  assert.equal(ok.success, true);
  if (ok.success) {
    assert.equal(ok.data.description, "Tarjetas digitales");
    assert.equal(ok.data.imageUrl, "https://res.cloudinary.com/demo/image/upload/v1/cat.png");
  }

  const nullables = categoryCreateSchema.safeParse({
    name: "X",
    slug: "x",
    description: null,
    imageUrl: null,
    imagePublicId: null,
    icon: "game",
  });
  assert.equal(nullables.success, true);

  for (const bad of [
    { name: "X", slug: "x", icon: "gift", imageUrl: "http://example.com/a.png" },
    { name: "X", slug: "x", icon: "gift", imageUrl: "javascript:alert(1)" },
    { name: "X", slug: "x", icon: "gift", imageUrl: `https://example.com/${"a".repeat(500)}` },
    { name: "X", slug: "x", icon: "gift", description: "x".repeat(2001) },
    { name: "X", slug: "x", hack: true },
    { name: "X", slug: "x", icon: "gift", hack: true },
    { name: "X", slug: "x" },
    { name: "X", slug: "x", icon: "not-an-icon" },
  ]) {
    assert.equal(categoryCreateSchema.safeParse(bad).success, false, JSON.stringify(bad));
  }
});

test("categoryUpdateSchema permite description/imageUrl parciales y mantiene imagePublicId", () => {
  const id = randomUUID();
  const ok = categoryUpdateSchema.safeParse({
    id,
    description: "Nueva",
    imageUrl: "https://cdn.example.com/c.png",
  });
  assert.equal(ok.success, true);

  const withPublicId = categoryUpdateSchema.safeParse({
    id,
    imagePublicId: "folder/id",
    imageUrl: null,
    icon: "stream",
  });
  assert.equal(withPublicId.success, true);

  assert.equal(categoryUpdateSchema.safeParse({ id }).success, true);
  assert.equal(
    categoryUpdateSchema.safeParse({ id, imageUrl: "ftp://example.com/x" }).success,
    false,
  );
});

test("create/list categorías persisten description e imageUrl", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const commands = catalogCommands(depsFor(c, admin));
    const token = randomUUID().slice(0, 8);
    const imageUrl = `https://res.cloudinary.com/demo/image/upload/v1/cat-${token}.png`;

    const created = await commands.createCategory({
      name: `Cat ${token}`,
      slug: `cat-${token}`,
      position: 2,
      status: "active",
      description: `Descripción ${token}`,
      imageUrl,
      imagePublicId: `playnexstore/content/cat-${token}`,
      icon: "game",
    });
    assert.equal(created.ok, true);
    if (!created.ok) return;

    const row = created.data as Record<string, unknown>;
    assert.equal(row.description, `Descripción ${token}`);
    assert.equal(row.image_url, imageUrl);
    assert.equal(row.image_public_id, `playnexstore/content/cat-${token}`);
    assert.equal(row.icon, "game");
    assert.equal(row.origin_source, "admin");
    assert.equal(row.origin_provider, null);
    assert.equal(row.is_home_featured, false);

    const db = await c.query<{
      description: string | null;
      image_url: string | null;
      image_public_id: string | null;
      icon: string;
    }>(`SELECT description, image_url, image_public_id, icon FROM categories WHERE id = $1`, [row.id]);
    assert.equal(db.rows[0].description, `Descripción ${token}`);
    assert.equal(db.rows[0].image_url, imageUrl);
    assert.equal(db.rows[0].image_public_id, `playnexstore/content/cat-${token}`);
    assert.equal(db.rows[0].icon, "game");

    let listed: CategoryRowDTO | undefined;
    for (let page = 1; page <= 50 && listed === undefined; page += 1) {
      const result = await commands.listCategories({ page });
      assert.equal(result.ok, true);
      if (!result.ok) return;
      listed = result.data.items.find((item) => item.id === row.id);
      if (page >= result.data.totalPages) break;
    }
    assert.ok(listed);
    assert.equal(listed.description, `Descripción ${token}`);
    assert.equal(listed.imageUrl, imageUrl);
    assert.equal(listed.imagePublicId, `playnexstore/content/cat-${token}`);
    assert.equal(listed.icon, "game");
    assert.equal(listed.isHomeFeatured, false);
    assert.equal(listed.originSource, "admin");
    assert.equal(listed.originProvider, null);

    const updated = await commands.updateCategory({
      id: String(row.id),
      description: null,
      imageUrl: null,
      imagePublicId: null,
      icon: "music",
      isHomeFeatured: true,
    });
    assert.equal(updated.ok, true);
    if (!updated.ok) return;
    const after = updated.data as Record<string, unknown>;
    assert.equal(after.description, null);
    assert.equal(after.image_url, null);
    assert.equal(after.image_public_id, null);
    assert.equal(after.icon, "music");
    assert.equal(after.is_home_featured, true);
    assert.equal(after.origin_source, "admin", "editar no pisa el origen");
    assert.equal(after.origin_provider, null);

    const raw = await c.query<{
      id: string;
      origin_source: string;
      origin_provider: string | null;
      is_home_featured: boolean;
    }>(
      `INSERT INTO categories (name, slug) VALUES ($1, $2)
       RETURNING id, origin_source, origin_provider, is_home_featured`,
      [`Legacy ${token}`, `legacy-${token}`],
    );
    assert.equal(raw.rows[0].origin_source, "unknown");
    assert.equal(raw.rows[0].origin_provider, null);
    assert.equal(raw.rows[0].is_home_featured, false);
  });
});
