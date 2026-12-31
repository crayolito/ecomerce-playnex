/**
 * S3 — con al menos una categoría activa, el editor del home deja de mostrar
 * categoría nula (la UI pinta «Sin categoría» cuando categoryName es null).
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import pg from "pg";
import { catalogCommands } from "../../src/features/admin/data/catalog-admin-commands";
import type { AdminDeps } from "../../src/features/admin/data/admin-mutation";
import { getHomeEditorData, toggleHomePromoProduct } from "../../src/features/admin/data/home";
import { seedHomeEditable } from "../../scripts/seed-home-editable.mts";
import type { SessionDTO } from "../../src/lib/session/types";

async function setup() {
  if (!process.env.DATABASE_URL_TEST) return null;
  const harness = await import("../../scripts/pg-test-harness.mjs");
  if (!harness.isHappyPathAvailable()) return null;
  const { url } = await harness.createEphemeralTestDatabase("adminhomecat");
  const pool = new pg.Pool({ connectionString: url, max: 2 });
  await seedHomeEditable(pool);
  const userId = randomUUID();
  await pool.query(
    `INSERT INTO users (id, email, password_hash, role) VALUES ($1, $2, 'x', 'admin')`,
    [userId, `admin-${userId}@test.local`],
  );
  const deps: AdminDeps = {
    getSession: async () => ({ userId, role: "admin" }) satisfies SessionDTO,
    getIp: async () => "203.0.113.33",
    pool,
    invalidate: () => {},
    securitySink: () => {},
  };
  return { pool, deps };
}

test("S3: asignar una categoría activa saca el Sin categoría del home", async () => {
  const h = await setup();
  if (!h) return;
  try {
    const token = randomUUID().slice(0, 8);
    const hidden = await h.pool.query<{ id: string }>(
      `INSERT INTO categories (name, slug, status) VALUES ($1, $2, 'hidden') RETURNING id`,
      [`Gif Card ${token}`, `gif-${token}`],
    );
    const active = await h.pool.query<{ id: string }>(
      `INSERT INTO categories (name, slug, status) VALUES ($1, $2, 'active') RETURNING id`,
      [`Gift Cards ${token}`, `gift-${token}`],
    );
    const product = await h.pool.query<{ id: string }>(
      `INSERT INTO products (title, slug, status, category_id)
       VALUES ($3, $1, 'active', $2) RETURNING id`,
      [`zona-${token}`, hidden.rows[0].id, `Zona Movie ${token}`],
    );
    await h.pool.query(
      `INSERT INTO product_categories (product_id, category_id, position) VALUES ($1, $2, 0)`,
      [product.rows[0].id, hidden.rows[0].id],
    );
    await h.pool.query(
      `INSERT INTO product_variants
         (product_id, name, fulfillment_type, price_mode, list_price, is_enabled,
          price_client_usd_mode, price_client_usd_amount, price_base_usd)
       VALUES ($1, 'v1', 'own_stock', 'fixed', 10, true, 'manual', 10, 10)`,
      [product.rows[0].id],
    );

    const featured = await toggleHomePromoProduct(h.deps, {
      productId: product.rows[0].id,
      featured: true,
    });
    assert.equal(featured.ok, true, JSON.stringify(featured));

    const before = await getHomeEditorData(h.deps);
    assert.equal(before.ok, true);
    if (!before.ok) return;
    const hiddenRow = before.data.products.find((row) => row.id === product.rows[0].id);
    assert.ok(hiddenRow);
    assert.equal(hiddenRow.categoryName, null);

    const updated = await catalogCommands(h.deps).updateProduct({
      id: product.rows[0].id,
      categoryIds: [active.rows[0].id, hidden.rows[0].id],
    });
    assert.equal(updated.ok, true, JSON.stringify(updated));

    const listed = await catalogCommands(h.deps).listProducts({ q: `Zona Movie ${token}` });
    assert.equal(listed.ok, true);
    if (!listed.ok) return;
    const listRow = listed.data.items.find((row) => row.id === product.rows[0].id);
    assert.ok(listRow);
    assert.deepEqual(
      listRow.categories.map((category) => category.name).sort(),
      [`Gift Cards ${token}`, `Gif Card ${token}`].sort(),
    );
    assert.equal(listRow.provider, null);

    const after = await getHomeEditorData(h.deps);
    assert.equal(after.ok, true);
    if (!after.ok) return;
    const activeRow = after.data.products.find((row) => row.id === product.rows[0].id);
    assert.ok(activeRow);
    assert.equal(activeRow.categoryName, `Gift Cards ${token}`);
  } finally {
    await h.pool.end();
  }
});
