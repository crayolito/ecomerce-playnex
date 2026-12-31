import assert from "node:assert/strict";
import { test } from "node:test";
import pg from "pg";
import { resolveOperationalHome } from "../../src/features/shop-home/data/home-operational";
import type { Queryable } from "../../src/lib/db/queryable";

test("S2 PG: el home trae todas las categorías destacadas activas, sin tope ni productos", async (t) => {
  if (!process.env.DATABASE_URL_TEST) {
    t.skip("DATABASE_URL_TEST ausente");
    return;
  }
  const harness = await import("../../scripts/pg-test-harness.mjs");
  if (!harness.isHappyPathAvailable()) {
    t.skip("PG no disponible");
    return;
  }
  const { url: dbUrl } = await harness.createEphemeralTestDatabase("homecats");
  const pool = new pg.Pool({ connectionString: dbUrl, max: 2 });
  try {
    const featured = [
      { slug: "cat-7", position: 7 },
      { slug: "cat-2", position: 2 },
      { slug: "cat-5", position: 5 },
      { slug: "cat-1", position: 1 },
      { slug: "cat-8", position: 8 },
      { slug: "cat-3", position: 3 },
      { slug: "cat-6", position: 6 },
    ];
    for (const category of featured) {
      await pool.query(
        `INSERT INTO categories (name, slug, status, position, is_home_featured)
         VALUES ($1, $2, 'active', $3, true)`,
        [`Nombre ${category.slug}`, category.slug, category.position],
      );
    }
    await pool.query(
      `INSERT INTO categories (name, slug, status, position, is_home_featured)
       VALUES ('No destacada', 'no-destacada', 'active', 0, false)`,
    );
    await pool.query(
      `INSERT INTO categories (name, slug, status, position, is_home_featured)
       VALUES ('Oculta destacada', 'oculta-destacada', 'hidden', 0, true)`,
    );

    const result = await resolveOperationalHome(
      { db: pool as unknown as Queryable },
      (() => {}) as unknown as typeof import("../../src/lib/log/app-log").logEvent,
    );
    assert.deepEqual(
      result.categoryTiles.map((tile) => tile.href),
      [
        "/categoria/cat-1",
        "/categoria/cat-2",
        "/categoria/cat-3",
        "/categoria/cat-5",
        "/categoria/cat-6",
        "/categoria/cat-7",
        "/categoria/cat-8",
      ],
    );
    assert.equal(result.categoryTiles.some((tile) => tile.href.includes("no-destacada")), false);
    assert.equal(result.categoryTiles.some((tile) => tile.href.includes("oculta-destacada")), false);
  } finally {
    await pool.end();
    await harness.dropEphemeralTestDatabase(dbUrl);
  }
});
