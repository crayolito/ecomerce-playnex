import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import type { Pool } from "pg";
import {
  ensureSchemaOnce,
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
} from "../../scripts/pg-test-harness.mjs";
import type { Queryable } from "../../src/features/entrega";
import type { SafeImage } from "../../src/lib/net/safe-image-fetch.ts";
import { ingestProviderImages } from "../../src/features/vemper/application/provider-image-ingestion.ts";

const hasDb = isHappyPathAvailable();
let sharedPool: Pool | null = null;

async function db(): Promise<Pool> {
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

test("provider image ingestion stores all keys incrementally, deduplicates, and preserves the admin cover", {
  skip: !hasDb,
}, async () => {
  const provider = `vmp_${randomUUID().replace(/-/g, "").slice(0, 12)}`;
  const externalProductId = `product-${randomUUID()}`;
  const providerVariantId = randomUUID();
  const productId = randomUUID();
  const localVariantId = randomUUID();
  const connection = await db();
  const sources = {
    square: "https://cdn.example/square.png",
    rectangular: "https://cdn.example/rectangular.png",
    smallSquare: "https://cdn.example/small.png",
  };
  const downloaded: string[] = [];
  const uploaded: string[] = [];
  let queryCount = 0;
  const countedConnection: Queryable = new Proxy(connection, {
    get(target, property, receiver) {
      if (property === "query") {
        return new Proxy(target.query.bind(target), {
          apply(query, _thisArg, args) {
            queryCount += 1;
            return Reflect.apply(query, target, args);
          },
        });
      }
      return Reflect.get(target, property, receiver);
    },
  });
  const services = {
    budgetMs: 25_000,
    download: async (url: string): Promise<SafeImage> => {
      downloaded.push(url);
      return { buffer: Buffer.from("same-image"), contentType: "image/png", format: "png" };
    },
    upload: async (input: { publicId: string }) => {
      uploaded.push(input.publicId);
      return {
        publicId: input.publicId,
        version: 7,
        width: 640,
        height: 640,
        format: "png",
        secureUrl: `https://res.cloudinary.com/demo/${input.publicId}.png`,
      };
    },
  };

  try {
    await connection.query(
      `INSERT INTO provider_variants
         (id, provider, external_price_id, external_product_id, cost, is_active, raw)
       VALUES ($1, $2, $3, $4, 1, true, $5::jsonb)`,
      [
        providerVariantId,
        provider,
        `price-${randomUUID()}`,
        externalProductId,
        JSON.stringify({ product: { images: sources } }),
      ],
    );
    await connection.query(
      `INSERT INTO products (id, title, slug, status)
       VALUES ($1, 'Image test', $2, 'hidden')`,
      [productId, `image-test-${productId}`],
    );
    await connection.query(
      `INSERT INTO product_variants
         (id, product_id, name, fulfillment_type, provider_variant_id, price_mode,
          list_price, is_enabled)
       VALUES ($1, $2, 'Variant', 'provider_code', $3, 'fixed', 10, true)`,
      [localVariantId, productId, providerVariantId],
    );
    await connection.query(
      `INSERT INTO product_images (product_id, public_id, is_cover, position)
       VALUES ($1, 'admin/selected-cover', true, 0)`,
      [productId],
    );

    queryCount = 0;
    const noBudget = await ingestProviderImages(countedConnection, provider, { ...services, budgetMs: 0 });
    assert.equal(noBudget.processed, 0);
    assert.equal(downloaded.length, 0);
    assert.ok(queryCount <= 6, `no-budget query count = ${queryCount}`);

    queryCount = 0;
    const first = await ingestProviderImages(countedConnection, provider, services);
    assert.equal(first.processed, 2);
    assert.equal(downloaded.length, 2);
    assert.equal(uploaded.length, 1, "identical bytes in the first batch upload only once");
    assert.ok(queryCount <= 6, `first-batch query count = ${queryCount}`);

    queryCount = 0;
    const second = await ingestProviderImages(countedConnection, provider, services);
    assert.equal(second.processed, 1);
    assert.equal(downloaded.length, 3);
    assert.equal(uploaded.length, 1, "the final key reuses the existing hash/public_id");
    assert.ok(queryCount <= 6, `second-batch query count = ${queryCount}`);

    const assets = await connection.query<{
      image_key: string;
      source_url: string;
      image_hash: string | null;
      image_public_id: string | null;
    }>(
      `SELECT image_key, source_url, image_hash, image_public_id
         FROM provider_product_images
        WHERE provider = $1 AND external_product_id = $2
        ORDER BY image_key`,
      [provider, externalProductId],
    );
    assert.deepEqual(
      assets.rows.map((row) => [row.image_key, row.source_url]),
      [
        ["rectangular", sources.rectangular],
        ["smallSquare", sources.smallSquare],
        ["square", sources.square],
      ],
    );
    assert.ok(assets.rows.every((row) => row.image_hash));
    assert.ok(assets.rows.every((row) => row.image_public_id === uploaded[0]));

    const images = await connection.query<{
      public_id: string;
      is_cover: boolean;
      provider_product_image_id: string | null;
    }>(
      `SELECT public_id, is_cover, provider_product_image_id
         FROM product_images
        WHERE product_id = $1
        ORDER BY position`,
      [productId],
    );
    assert.equal(images.rows.filter((row) => row.is_cover).length, 1);
    assert.equal(images.rows[0]?.public_id, "admin/selected-cover");
    assert.equal(images.rows.filter((row) => row.provider_product_image_id).length, 3);

    queryCount = 0;
    const noWork = await ingestProviderImages(countedConnection, provider, services);
    assert.equal(noWork.processed, 0);
    assert.equal(downloaded.length, 3);
    assert.equal(uploaded.length, 1);
    assert.ok(queryCount <= 6, `no-work query count = ${queryCount}`);
  } finally {
    await connection.query(`DELETE FROM product_images WHERE product_id = $1`, [productId]);
    await connection.query(`DELETE FROM provider_product_images WHERE provider = $1`, [provider]);
    await connection.query(`DELETE FROM product_variants WHERE id = $1`, [localVariantId]);
    await connection.query(`DELETE FROM products WHERE id = $1`, [productId]);
    await connection.query(`DELETE FROM provider_variants WHERE provider = $1`, [provider]);
  }
});
