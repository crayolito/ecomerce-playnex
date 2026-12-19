import assert from "node:assert/strict";
import { test } from "node:test";
import {
  normalizeVemperCategories,
  normalizeVemperProducts,
} from "../../src/features/vemper/domain/vemper-shape.ts";

test("normalizeVemperCategories: payload de data con id/name/slug/state/productCount", () => {
  const categories = normalizeVemperCategories([
    {
      id: "ec877fe3-b270-48bf-979b-c828629d1769",
      name: "Direct Top Up",
      slug: "direct-top-up",
      state: true,
      productCount: 10,
    },
    { id: null, name: "sin id" },
    { name: "sin id tampoco" },
  ]);
  assert.deepEqual(categories, [
    {
      externalCategoryId: "ec877fe3-b270-48bf-979b-c828629d1769",
      name: "Direct Top Up",
      slug: "direct-top-up",
      state: true,
      productCount: 10,
    },
  ]);
});

test("normalizeVemperCategories: tolera basura y ausentes sin inventar", () => {
  assert.deepEqual(normalizeVemperCategories(null), []);
  assert.deepEqual(normalizeVemperCategories({ data: "nope" }), []);
  const [category] = normalizeVemperCategories([{ id: "c1" }]);
  assert.deepEqual(category, {
    externalCategoryId: "c1",
    name: null,
    slug: null,
    state: null,
    productCount: null,
  });
});

test("normalizeVemperProducts: copia los ids de categories[] (AC-CAT-1)", () => {
  const [product] = normalizeVemperProducts({
    products: [
      {
        id: "prod-1",
        title: "Free Fire",
        categories: [
          { id: "cat-gaming", name: "Gaming" },
          { id: "cat-gaming", name: "Gaming" },
          { id: "cat-topup", name: "Direct Top Up" },
        ],
        prices: [{ id: "price-1", price: 1.9 }],
      },
    ],
  });
  assert.deepEqual(product.categoryExternalIds, ["cat-gaming", "cat-topup"]);
});

test("normalizeVemperProducts: sin categories[] queda vacío, nunca null", () => {
  const [product] = normalizeVemperProducts({ products: [{ id: "prod-2", title: "X", prices: [] }] });
  assert.deepEqual(product.categoryExternalIds, []);
});

test("normalizeVemperProducts: preserva las tres imágenes del proveedor", () => {
  const [product] = normalizeVemperProducts({
    products: [{
      id: "prod-images",
      title: "Images",
      images: {
        square: "http://cdn.example/square.jpg",
        rectangular: "https://cdn.example/rectangular.jpg",
        smallSquare: "https://cdn.example/small.jpg",
      },
      prices: [],
    }],
  });

  assert.deepEqual(product.images, {
    square: "https://cdn.example/square.jpg",
    rectangular: "https://cdn.example/rectangular.jpg",
    smallSquare: "https://cdn.example/small.jpg",
  });
});
