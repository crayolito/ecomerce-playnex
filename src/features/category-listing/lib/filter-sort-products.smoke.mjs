/**
 * Smoke nivel 2 — filterAndSortProducts + cobertura catálogo/PDP.
 * Correr: npm run test:catalog
 *
 * Usa TypeScript del proyecto para transpilear los módulos fuente (sin Vitest).
 */

import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, "../../../..");
const require = createRequire(import.meta.url);
const ts = require("typescript");

function transpileToTemp(relativePath) {
  const abs = join(root, relativePath);
  const source = readFileSync(abs, "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
    },
    fileName: abs,
  });
  return outputText;
}

const tempDir = mkdtempSync(join(tmpdir(), "pns-filter-smoke-"));

try {
  const accountTypesJs = transpileToTemp("data/account.types.ts");
  const accountMocksJs = transpileToTemp("data/account.ts").replace(
    '"./account.types"',
    '"./account.types.js"',
  );
  const shopTypesJs = transpileToTemp("data/shop-home.types.ts");
  const shopMocksJs = transpileToTemp("data/shop-home.ts")
    .replace('"./shop-home.types"', '"./shop-home.types.js"')
    .replace('"./account"', '"./account.js"');
  const detailTypesJs = transpileToTemp("data/product-detail.types.ts");
  const detailMocksJs = transpileToTemp("data/product-detail.ts").replace(
    '"./product-detail.types"',
    '"./product-detail.types.js"',
  );
  const moneyJs = transpileToTemp("src/lib/currency/money.ts");
  const filterJs = transpileToTemp(
    "src/features/category-listing/lib/filter-sort-products.ts",
  )
    .replace(
      '"../../../../data/shop-home.types"',
      JSON.stringify(pathToFileURL(join(tempDir, "shop-home.types.js")).href),
    )
    .replace(
      '"../../../lib/currency/money"',
      JSON.stringify(pathToFileURL(join(tempDir, "money.js")).href),
    );

  writeFileSync(join(tempDir, "account.types.js"), accountTypesJs);
  writeFileSync(join(tempDir, "account.js"), accountMocksJs);
  writeFileSync(join(tempDir, "shop-home.types.js"), shopTypesJs);
  writeFileSync(join(tempDir, "shop-home.js"), shopMocksJs);
  writeFileSync(join(tempDir, "product-detail.types.js"), detailTypesJs);
  writeFileSync(join(tempDir, "product-detail.js"), detailMocksJs);
  writeFileSync(join(tempDir, "money.js"), moneyJs);
  writeFileSync(join(tempDir, "filter-sort-products.js"), filterJs);

  const { shopHomeMocks } = await import(
    pathToFileURL(join(tempDir, "shop-home.js")).href
  );
  const { getProductById } = await import(
    pathToFileURL(join(tempDir, "product-detail.js")).href
  );
  const { amountToCents } = await import(
    pathToFileURL(join(tempDir, "money.js")).href
  );
  const { filterAndSortProducts } = await import(
    pathToFileURL(join(tempDir, "filter-sort-products.js")).href
  );

  const products = shopHomeMocks.products;
  const categories = shopHomeMocks.categories;

  assert.ok(
    products.length >= 24 && products.length <= 30,
    `products.length=${products.length}`,
  );
  assert.ok(
    products.every((p) => typeof p.platform === "string"),
    "todos con platform",
  );
  assert.ok(
    products.every(
      (p) =>
        typeof p.soldCount === "number" &&
        Number.isInteger(p.soldCount) &&
        p.soldCount >= 0,
    ),
    "todos con soldCount entero >= 0",
  );

  // Cada categoría del nav tiene ≥1 producto
  for (const category of categories) {
    const count = products.filter((p) => p.category === category.label).length;
    assert.ok(
      count >= 1,
      `categoría ${category.label} (${category.id}) sin productos`,
    );
  }

  // Todo product.id de shop-home tiene PDP
  for (const product of products) {
    assert.ok(
      getProductById(product.id),
      `falta PDP para ${product.id}`,
    );
  }

  const DEFAULT = {
    categoryIds: [],
    priceMinCents: null,
    priceMaxCents: null,
    platforms: [],
    sort: "relevancia",
  };

  // (a) rango precio inclusivo
  {
    const out = filterAndSortProducts(
      products,
      { ...DEFAULT, priceMinCents: 1000, priceMaxCents: 1500 },
      categories,
    );
    assert.ok(out.length > 0, "precio: hay matches");
    assert.ok(
      out.every(
        (p) => amountToCents(p.price.amount) >= 1000 && amountToCents(p.price.amount) <= 1500,
      ),
      "precio inclusivo",
    );
  }

  // (b) platform checklist
  {
    const out = filterAndSortProducts(
      products,
      { ...DEFAULT, platforms: ["mobile"] },
      categories,
    );
    assert.ok(out.length > 0, "platform: hay matches");
    assert.ok(out.every((p) => p.platform === "mobile"), "solo mobile");
  }

  // (c) cada sort key
  {
    const byRelevancia = filterAndSortProducts(
      products,
      { ...DEFAULT, sort: "relevancia" },
      categories,
    );
    assert.deepEqual(
      byRelevancia.map((p) => p.id),
      products.map((p) => p.id),
      "relevancia = orden de entrada",
    );

    const asc = filterAndSortProducts(
      products,
      { ...DEFAULT, sort: "precio-asc" },
      categories,
    );
    for (let i = 1; i < asc.length; i++) {
      const prev = asc[i - 1];
      const cur = asc[i];
      if (amountToCents(prev.price.amount) === amountToCents(cur.price.amount)) {
        assert.ok(prev.name.localeCompare(cur.name) <= 0, "asc tie-break name");
      } else {
        assert.ok(amountToCents(prev.price.amount) < amountToCents(cur.price.amount), "precio-asc");
      }
    }

    const desc = filterAndSortProducts(
      products,
      { ...DEFAULT, sort: "precio-desc" },
      categories,
    );
    for (let i = 1; i < desc.length; i++) {
      const prev = desc[i - 1];
      const cur = desc[i];
      if (amountToCents(prev.price.amount) === amountToCents(cur.price.amount)) {
        assert.ok(prev.name.localeCompare(cur.name) <= 0, "desc tie-break name");
      } else {
        assert.ok(amountToCents(prev.price.amount) > amountToCents(cur.price.amount), "precio-desc");
      }
    }

    const BEST = new Set(["mas-vendido", "top-ventas"]);
    const sold = filterAndSortProducts(
      products,
      { ...DEFAULT, sort: "mas-vendidos" },
      categories,
    );
    for (let i = 1; i < sold.length; i++) {
      const prev = sold[i - 1];
      const cur = sold[i];
      if (prev.soldCount !== cur.soldCount) {
        assert.ok(
          prev.soldCount > cur.soldCount,
          `mas-vendidos soldCount desc: ${prev.id} vs ${cur.id}`,
        );
      } else {
        const prevBest = BEST.has(prev.badge);
        const curBest = BEST.has(cur.badge);
        if (prevBest !== curBest) {
          assert.ok(prevBest, "mas-vendidos tie-break badge");
        } else {
          assert.ok(
            prev.name.localeCompare(cur.name) <= 0,
            "mas-vendidos tie-break name",
          );
        }
      }
    }
  }

  // (d) empty por filtros extremos
  {
    const out = filterAndSortProducts(
      products,
      {
        ...DEFAULT,
        priceMinCents: 999_999,
        priceMaxCents: 1_000_000,
        platforms: ["console"],
      },
      categories,
    );
    assert.equal(out.length, 0, "empty sin matches");
  }

  // Música y Entretenimiento densificadas
  {
    const musica = filterAndSortProducts(
      products,
      { ...DEFAULT, categoryIds: ["musica"] },
      categories,
    );
    assert.ok(musica.length >= 2, `musica densificada (${musica.length})`);

    const entretenimiento = filterAndSortProducts(
      products,
      { ...DEFAULT, categoryIds: ["entretenimiento"] },
      categories,
    );
    assert.ok(
      entretenimiento.length >= 2,
      `entretenimiento densificada (${entretenimiento.length})`,
    );
  }

  console.log(
    "OK filter-sort-products smoke (%d products, %d categories, PDP ok)",
    products.length,
    categories.length,
  );
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}
