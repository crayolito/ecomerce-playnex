import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import type { PoolClient } from "pg";
import {
  CATALOG_UNAVAILABLE,
  PRICE_BELOW_COST,
  PRICE_CURRENCY_INVALID,
  VARIANT_NOT_FOUND,
} from "../../src/lib/errors/codes.ts";
import { BusinessError } from "../../src/lib/errors/problem.ts";
import {
  pickLowestDisplayPrice,
  resolveUnitPricesBatch,
  type BatchPriceResult,
} from "../../src/features/product-detail/lib/price-resolver.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

test("T-09 estático: exports de precio sin 'use cache' y sin fórmulas legado", () => {
  const dir = join(root, "src/features/product-detail/lib");
  for (const file of [
    "price-resolver.ts",
    "price-batch-sql.ts",
    "price-fx.ts",
    "price-floor.ts",
    "price-margin-guard.ts",
    "request-prices.ts",
  ]) {
    const src = readFileSync(join(dir, file), "utf8");
    assert.doesNotMatch(src, /^\s*['"]use cache['"]\s*;?\s*$/m, file);
  }
  const resolver = readFileSync(join(dir, "price-resolver.ts"), "utf8");
  assert.doesNotMatch(resolver, /min_margin_pct/, "cálculo de margen fuera del resolver");
  assert.doesNotMatch(resolver, /\blist_price\b/);
  assert.match(resolver, /import "server-only";/);
});

test("T-09 puro: moneda inválida se rechaza sin tocar BD; 0 variantes → []", async () => {
  const calls: string[] = [];
  const fakeDb = {
    query: async () => {
      calls.push("query");
      throw new Error("no debe consultar");
    },
  };
  await assert.rejects(
    resolveUnitPricesBatch({
      variantIds: ["0192f5d0-0000-7000-8000-000000000001"],
      session: null,
      currency: "EUR",
      db: fakeDb as unknown as PoolClient,
    }),
    (error: unknown) => {
      assert.ok(error instanceof BusinessError);
      assert.equal(error.code, PRICE_CURRENCY_INVALID);
      return true;
    },
  );
  assert.deepEqual(calls, []);

  const empty = await resolveUnitPricesBatch({
    variantIds: [],
    session: null,
    currency: "BOB",
    db: fakeDb as unknown as PoolClient,
  });
  assert.deepEqual(empty, []);
  assert.deepEqual(calls, []);
});

test("T-09 pickLowestDisplayPrice: mínimo, iguales, sólo errores y vacío", () => {
  const price = (variantId: string, amount: string): BatchPriceResult => ({
    ok: true,
    variantId,
    price: {
      variantId,
      amount,
      currency: "BOB",
      roleAudience: "client",
      priceMode: "manual",
      fxRateUsed: null,
    },
  });
  const err = (variantId: string, code: string): BatchPriceResult => ({
    ok: false,
    variantId,
    code,
  });

  assert.deepEqual(
    pickLowestDisplayPrice([price("a", "100.00"), price("b", "80.50")]),
    { ok: true, amount: "80.50", currency: "BOB", isFrom: true },
  );
  assert.deepEqual(
    pickLowestDisplayPrice([price("a", "80.00"), price("b", "80.0")]),
    { ok: true, amount: "80.00", currency: "BOB", isFrom: false },
  );
  assert.deepEqual(
    pickLowestDisplayPrice([err("a", VARIANT_NOT_FOUND), price("b", "12.00")]),
    { ok: true, amount: "12.00", currency: "BOB", isFrom: false },
  );
  assert.deepEqual(
    pickLowestDisplayPrice([
      err("a", VARIANT_NOT_FOUND),
      err("b", PRICE_BELOW_COST),
    ]),
    { ok: false, code: VARIANT_NOT_FOUND },
  );
  assert.deepEqual(pickLowestDisplayPrice([]), {
    ok: false,
    code: CATALOG_UNAVAILABLE,
  });
});
