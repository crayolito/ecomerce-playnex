/**
 * UI-015 / UI-016 — "Editar" del carrito navega al PDP con variante y datos;
 * CTAs del carrito apuntan a /catalogo.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import {
  buildCartEditHref,
  toCartItemView,
} from "../../src/features/cart-view/lib/cart-view-model.ts";
import { readCartState } from "../../src/features/cart-view/lib/cart-state.ts";
import { buildPdpCartLine } from "../../src/features/product-detail/lib/build-pdp-cart-line.ts";

test("UI-015: la línea del PDP guarda el slug del producto en el display", () => {
  const line = buildPdpCartLine({
    product: {
      id: "p1",
      slug: "apex-legends-coins",
      name: "Apex Legends Coins",
      imageSrc: "/brand/logo.jpeg",
    },
    variant: {
      id: "v1",
      name: "1000 coins",
      price: { amount: "25.00", currency: "USD" },
    },
    quantity: 1,
    fieldValues: {},
    fields: [],
  });
  assert.ok(line);
  assert.equal(line.display.productSlug, "apex-legends-coins");
  assert.equal(line.display.productId, "p1");
});

test("UI-015: readCartState conserva productSlug y tolera carritos legacy sin slug", () => {
  const withSlug = readCartState(
    JSON.stringify({
      version: 1,
      updatedAt: "2026-12-19T00:00:00.000Z",
      lines: [
        {
          variantId: "v1",
          quantity: 1,
          inputData: { player_id: "123" },
          display: {
            productId: "p1",
            productSlug: "apex-legends-coins",
            productTitle: "Apex",
            variantName: "1000",
            imageUrl: "/x.png",
            unitPriceAmount: "25.00",
          },
        },
      ],
    }),
  );
  assert.equal(withSlug.lines[0]?.display.productSlug, "apex-legends-coins");

  const legacy = readCartState(
    JSON.stringify({
      version: 1,
      updatedAt: "2026-12-19T00:00:00.000Z",
      lines: [
        {
          variantId: "v2",
          quantity: 1,
          inputData: {},
          display: {
            productId: "p2",
            productTitle: "Legacy",
            variantName: "x",
            imageUrl: "/x.png",
            unitPriceAmount: "1.00",
          },
        },
      ],
    }),
  );
  assert.equal(legacy.lines.length, 1);
  assert.equal("productSlug" in (legacy.lines[0]?.display ?? {}), false);
});

test("UI-015: buildCartEditHref arma /productos/<slug> con variante y datos precargados", () => {
  const view = toCartItemView(
    {
      variantId: "v1",
      quantity: 2,
      inputData: { player_id: "12345", server: "EU" },
      display: {
        productId: "p1",
        productSlug: "apex-legends-coins",
        productTitle: "Apex",
        variantName: "1000",
        imageUrl: "/x.png",
        unitPriceAmount: "25.00",
      },
    },
    "line-1",
  );
  const href = buildCartEditHref(view);
  assert.ok(href);
  const url = new URL(href, "http://localhost");
  assert.equal(url.pathname, "/productos/apex-legends-coins");
  assert.equal(url.searchParams.get("variante"), "v1");
  assert.equal(url.searchParams.get("dato.player_id"), "12345");
  assert.equal(url.searchParams.get("dato.server"), "EU");
});

test("UI-015: sin slug no hay enlace de edición", () => {
  assert.equal(
    buildCartEditHref({ productSlug: null, variantId: "v1", inputData: {} }),
    null,
  );
  assert.equal(
    buildCartEditHref({ productSlug: "  ", variantId: "v1", inputData: {} }),
    null,
  );
});

test("UI-016: CTAs del carrito vacío y Seguir comprando van a /catalogo", () => {
  const root = resolve(process.cwd());
  const emptyCart = readFileSync(
    resolve(root, "src/features/cart-view/components/empty-cart.tsx"),
    "utf8",
  );
  const view = readFileSync(
    resolve(root, "src/features/cart-view/components/cart-view-client.tsx"),
    "utf8",
  );
  assert.match(emptyCart, /<Link href="\/catalogo"[^>]*>\s*Explorar catálogo/);
  assert.match(view, /<Link\s+href="\/catalogo"[^>]*>\s*← Seguir comprando/);
  assert.equal(/<Link href="\/"/.test(emptyCart), false);
});
