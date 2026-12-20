import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import { loadComponent, renderToHtml, React } from "./render-helper.mjs";
import type { ResolvedPromoItem } from "../../src/features/shop-home/data/home-view-types";

const { ProductCard } = loadComponent(
  "src/features/shop-home/components/product-card.tsx",
);
const { ProductsSection } = loadComponent(
  "src/features/shop-home/components/products-section.tsx",
);

const product = {
  id: "prod-1",
  slug: "gift-card",
  name: "Gift Card $10",
  description: "Saldo digital",
  categoryName: "Gift Cards",
  categorySlug: "gift-cards",
  imageSrc: "/placeholders/product-gift.svg",
  imageAlt: "Gift Card $10",
  imageWidth: 400,
  imageHeight: 300,
  isAvailable: true,
  variantIds: ["11111111-1111-4111-8111-111111111111"],
};

test("T-13 ProductCard home: ribbon, precio batch formateado, categoría, estado y PDP sin PriceSlot", () => {
  const html = renderToHtml(
    React.createElement(ProductCard, {
      product,
      ribbon: "Oferta",
      displayPrice: {
        ok: true,
        amount: "50.00",
        currency: "BOB",
        isFrom: false,
      },
    }),
  );
  assert.match(html, /data-testid="product-ribbon"[^>]*>Oferta</);
  assert.match(html, /data-testid="home-price"[^>]*data-currency="BOB"[^>]*>Bs 50,00</);
  assert.match(html, /Gift Cards/);
  assert.match(html, /href="\/productos\/gift-card"/);
  assert.match(html, /alt="Gift Card \$10"/);
  // S3: la card muestra estado real de stock; toda la card sigue siendo un único link.
  assert.match(html, /data-testid="product-stock"[^>]*data-state="in"[^>]*>En stock</);
  assert.equal(html.includes("<article"), false);
  assert.equal((html.match(/<a /g) ?? []).length, 1, "un solo enlace en la card");
  assert.match(html, /aspect-\[4\/5\]/);
  assert.equal(html.includes("Ver detalle"), false);
  assert.equal(html.includes("data-testid=\"price-slot"), false);
  assert.equal(html.includes("price-slot-loading"), false);
});

test("T-13 ProductCard: agotado conserva precio real y link al PDP; USD desde; precio error sin inventar monto", () => {
  const soldOut = renderToHtml(
    React.createElement(ProductCard, {
      product: { ...product, slug: "suscripcion", isAvailable: false },
      ribbon: null,
      displayPrice: {
        ok: true,
        amount: "12.50",
        currency: "USD",
        isFrom: true,
      },
    }),
  );
  // S3: si todas las variantes están agotadas se muestra «Sin stock»; conserva precio real y link.
  assert.match(soldOut, /data-testid="product-stock"[^>]*data-state="out"[^>]*>Sin stock</);
  assert.equal(soldOut.includes("Agotado"), false);
  assert.match(soldOut, /Desde<\/span>\s*USD 12,50/);
  assert.equal(soldOut.includes('href="/productos/suscripcion"'), true);
  assert.equal(soldOut.includes("product-ribbon"), false);

  // Badge automático (S3): se muestra si no hay ribbon manual; el ribbon manual lo reemplaza.
  const withBadge = renderToHtml(
    React.createElement(ProductCard, {
      product,
      ribbon: null,
      badge: "Nueva",
      displayPrice: {
        ok: true,
        amount: "50.00",
        currency: "BOB",
        isFrom: false,
      },
    }),
  );
  assert.match(withBadge, /data-testid="product-auto-badge"[^>]*>Nueva</);
  const manualWins = renderToHtml(
    React.createElement(ProductCard, {
      product,
      ribbon: "Oferta",
      badge: "Top en ventas",
      displayPrice: {
        ok: true,
        amount: "50.00",
        currency: "BOB",
        isFrom: false,
      },
    }),
  );
  assert.match(manualWins, /data-testid="product-ribbon"[^>]*>Oferta</);
  assert.equal(manualWins.includes("Top en ventas"), false, "un solo badge por card");

  const failed = renderToHtml(
    React.createElement(ProductCard, {
      product,
      displayPrice: { ok: false, code: "VARIANT_PRICE_INCOMPLETE" },
    }),
  );
  assert.match(failed, />Precio no disponible</);
  assert.equal(failed.includes("BOB"), false);
  assert.equal(failed.includes("USD"), false);
  assert.match(failed, /data-state="unavailable"/);
});

test("T-13 catálogo sigue montando PriceSlot cuando no recibe displayPrice", () => {
  const source = readFileSync(
    resolve(process.cwd(), "src/features/shop-home/components/product-card.tsx"),
    "utf8",
  );
  assert.match(source, /displayPrice \? \(\s*<HomeCardPrice/);
  assert.match(source, /<PriceSlot variantIds=\{product\.variantIds\} \/>/);
  const html = renderToHtml(React.createElement(ProductCard, { product }));
  assert.equal(html.includes('data-testid="product-card"'), true);
  assert.equal(html.includes('data-testid="price-slot-loading"'), true);
});

test("T-13 ProductsSection: vacía no renderiza y con ítems monta tarjetas con ribbon/precio", () => {
  const empty = renderToHtml(
    React.createElement(ProductsSection, {
      title: "Vacía",
      subtitle: "Sin productos",
      items: [],
    }),
  );
  assert.equal(empty, "");

  const item: ResolvedPromoItem = {
    id: "promo-1",
    ribbon: "Top",
    product,
    displayPrice: {
      ok: true,
      amount: "50.00",
      currency: "BOB",
      isFrom: false,
    },
  };
  const html = renderToHtml(
    React.createElement(ProductsSection, {
      title: "Ofertas",
      subtitle: "Destacadas",
      items: [item],
    }),
  );
  assert.match(html, /Ofertas<\/h2>/);
  assert.match(html, /data-testid="product-ribbon"[^>]*>Top</);
  assert.match(html, /Bs 50,00/);
  assert.equal((html.match(/data-testid="product-card"/g) ?? []).length, 1);
});
