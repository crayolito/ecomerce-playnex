import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { resolve } from "node:path";
import { loadComponent, renderToHtml, React } from "./render-helper.mjs";
import type { HomeViewData } from "../../src/features/shop-home/data/home-view-types";

const { HomeView } = loadComponent(
  "src/features/shop-home/components/home-view.tsx",
);

function makeView(overrides: Partial<HomeViewData> = {}): HomeViewData {
  return {
    sourceVersion: 1,
    currentYear: 2026,
    sections: [
      {
        type: "payments",
        visible: true,
        label: "Métodos de pago",
        methods: [
          {
            id: "qr",
            name: "QR",
            imageSrc: "/placeholders/qr.svg",
            imageAlt: "QR",
            imageWidth: 80,
            imageHeight: 40,
          },
        ],
      },
      {
        type: "hero",
        visible: true,
        autoplay: false,
        slides: [
          {
            id: "s1",
            src: "/placeholders/slide-gift.svg",
            alt: "Slide uno",
            width: 1200,
            height: 400,
            href: null,
            external: false,
            durationMs: 4000,
            active: true,
          },
        ],
      },
      {
        type: "why_us",
        visible: false,
        title: "Oculta",
        subtitle: "No debe verse",
        features: [
          {
            id: "f1",
            icon: "gift",
            title: "Feature oculta",
            description: "Nunca",
          },
        ],
      },
      {
        type: "promotions",
        visible: true,
        title: "Ofertas",
        subtitle: "Promos visibles",
        status: "ok",
        errorCode: null,
        items: [
          {
            id: "p1",
            ribbon: "Oferta",
            product: {
              id: "prod-1",
              slug: "gift-card",
              name: "Gift Card",
              description: "Saldo",
              categoryName: "Gift Cards",
              categorySlug: "gift-cards",
              imageSrc: "/placeholders/product-gift.svg",
              imageAlt: "Gift Card",
              imageWidth: 400,
              imageHeight: 300,
              isAvailable: true,
              variantIds: ["11111111-1111-4111-8111-111111111111"],
            },
            displayPrice: {
              ok: true,
              amount: "50.00",
              currency: "BOB",
              isFrom: false,
            },
          },
        ],
      },
      {
        type: "why_us",
        visible: true,
        title: "Por qué elegirnos",
        subtitle: "Visible",
        features: [
          {
            id: "f2",
            icon: "shield",
            title: "Seguro",
            description: "Entrega digital",
          },
        ],
      },
    ],
    categories: [
      {
        id: "cat-1",
        label: "Gift Cards",
        href: "/categoria/gift-cards",
        imageSrc: null,
        imageAlt: "Gift Cards",
        productCount: 2,
        icon: "gift",
      },
    ],
    chrome: {} as HomeViewData["chrome"],
    warnings: [],
    ...overrides,
  };
}

test("T-11 HomeView: orden respetado, ocultas/vacías omitidas y h1 accesible siempre", () => {
  const html = renderToHtml(React.createElement(HomeView, { data: makeView() }));

  assert.match(html, /<h1[^>]*class="sr-only"[^>]*>PlayNexStore — tienda de productos digitales<\/h1>/);
  const paymentsIndex = html.indexOf("Métodos de pago");
  const heroIndex = html.indexOf('data-testid="hero-carousel"');
  const offersIndex = html.indexOf("Ofertas</h2>");
  const categoriesIndex = html.indexOf("Explora por categoría");
  const whyUsIndex = html.indexOf("Por qué elegirnos");
  assert.ok(
    paymentsIndex >= 0 &&
      heroIndex >= 0 &&
      offersIndex >= 0 &&
      categoriesIndex >= 0 &&
      whyUsIndex >= 0,
  );
  assert.ok(paymentsIndex < heroIndex, "respeta el orden de sections");
  assert.ok(heroIndex < offersIndex);
  // S2: ofertas destacadas antes que la grilla de categorías.
  assert.ok(offersIndex < categoriesIndex, "ofertas antes que categorías");
  assert.ok(categoriesIndex < whyUsIndex, "why_us en su lugar del orden");
  // S4: vuelve la sección editable «Por qué elegirnos»; sin franja fija.
  assert.equal(html.includes('data-testid="trust-strip"'), false);
  assert.equal(html.includes('data-testid="hero-band"'), false);
  assert.equal(html.includes("No debe verse"), false, "sección visible:false omitida");
  assert.match(html, /Por qué elegirnos<\/h2>/);
  assert.match(html, /Seguro/);
  assert.match(html, /Entrega digital/);
  assert.equal(html.includes("Feature oculta"), false);
  assert.equal(html.includes("Gift Card"), true);
  assert.match(html, /data-testid="category-tile"/);
  assert.equal((html.match(/<h1/g) ?? []).length, 1, "un solo h1");
  // Sin chrome duplicado ni landmarks ajenos al layout.
  assert.equal(html.includes("<header"), false);
  assert.equal(html.includes("<footer"), false);
  assert.equal(html.includes("<main"), false);
  // Slide none sin anchor y sin href="#".
  assert.equal(html.includes('href="#"'), false);
  assert.equal(
    /aria-label="Slide uno"[^>]*href=/.test(html),
    false,
    "slide sin destino no se envuelve en anchor",
  );
});

test("T-11 HomeView: estado seguro con todas las secciones ocultas o vacías (solo h1)", () => {
  const view = makeView({
    sections: [
      { type: "hero", visible: false, autoplay: true, slides: [] },
      {
        type: "promotions",
        visible: true,
        title: "Vacía",
        subtitle: "Sin ítems",
        status: "ok",
        errorCode: null,
        items: [],
      },
      {
        type: "promotions",
        visible: true,
        title: "Con error",
        subtitle: "Fallo",
        status: "error",
        errorCode: "CATALOG_UNAVAILABLE",
        items: [
          {
            id: "x",
            ribbon: null,
            product: {
              id: "prod-x",
              slug: "x",
              name: "No debe renderizar",
              description: null,
              categoryName: null,
              categorySlug: null,
              imageSrc: "/brand/logo.jpeg",
              imageAlt: "x",
              imageWidth: 400,
              imageHeight: 300,
              isAvailable: true,
              variantIds: [],
            },
            displayPrice: { ok: false, code: "CATALOG_UNAVAILABLE" },
          },
        ],
      },
      {
        type: "why_us",
        visible: true,
        title: "Sin features",
        subtitle: "",
        features: [],
      },
      { type: "payments", visible: false, label: "Pagos", methods: [] },
    ],
  });
  const html = renderToHtml(React.createElement(HomeView, { data: view }));
  assert.equal((html.match(/<h1/g) ?? []).length, 1);
  assert.equal(html.includes("Vacía"), false);
  assert.equal(html.includes("Con error"), false);
  assert.equal(html.includes("No debe renderizar"), false);
  assert.equal(html.includes("Sin features"), false);
  assert.equal(html.includes("hero-carousel"), false);
});

test("T-11 page: usa getHomeView + HomeView sin StoreHeader/StoreFooter/main propios", () => {
  const page = readFileSync(
    resolve(process.cwd(), "src/app/(shop)/page.tsx"),
    "utf8",
  );
  assert.match(page, /import \{ HomeView \}/);
  assert.match(page, /getHomeView\(\)/);
  assert.match(page, /Suspense/);
  assert.match(page, /<HomeView data=\{/);
  assert.doesNotMatch(page, /StoreHeader|StoreFooter/);
  assert.doesNotMatch(page, /<main/);
  assert.doesNotMatch(page, /shopHomeMocks/);
});
