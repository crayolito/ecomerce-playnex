import assert from "node:assert/strict";
import { test } from "node:test";
import pg from "pg";
import {
  DEFAULT_HOME_CONTENT,
  HOME_LIMITS,
} from "../../data/home-editable";
import type { HomeContent, HomeSection } from "../../data/home-editable.types";
import {
  resolveHomeView,
  type HomeViewData,
} from "../../src/features/shop-home/data/home-view";
import { resolveUnitPrice } from "../../src/features/product-detail/lib/price-resolver";
import { CATALOG_UNAVAILABLE } from "../../src/lib/errors/codes";
import type { Queryable } from "../../src/lib/db/queryable";
import type { SessionDTO } from "../../src/lib/session/types";

const customer: SessionDTO = { userId: "u-customer", role: "customer" };

function promotionsOf(content: HomeContent) {
  const section = content.sections.find((s) => s.type === "promotions");
  if (!section || section.type !== "promotions") {
    throw new Error("promociones ausente");
  }
  return section;
}

function buildContent(input: {
  categoryIds?: string[];
  promoIds?: string[];
  footerProductId?: string;
}): HomeContent {
  const content = structuredClone(DEFAULT_HOME_CONTENT);
  promotionsOf(content).items = (input.promoIds ?? []).map((productId, i) => ({
    id: `promo-${i + 1}`,
    productId,
    ribbon: i === 0 ? "Oferta" : null,
  }));
  content.chrome.header.categories = {
    visible: true,
    items: (input.categoryIds ?? []).map((categoryId) => ({
      categoryId,
      icon: "gift",
      description: "Categoría de prueba",
    })),
  };
  content.chrome.header.promo = {
    message: "Llevá tus gift cards",
    ctaLabel: "Ver más",
    destination: { type: "url", url: "https://example.com/promo" },
    icon: "gift",
    active: true,
  };
  content.chrome.footer.groups = [
    {
      title: "Productos",
      links: [
        {
          label: "Producto",
          destination: input.footerProductId
            ? { type: "product", productId: input.footerProductId }
            : { type: "page", page: "catalogo" },
        },
      ],
    },
  ];
  content.chrome.footer.socials = [
    {
      network: "instagram",
      label: "Instagram",
      url: "https://instagram.com/playnex",
    },
    { network: "x", label: "X", url: null },
  ];
  return content;
}

function throwingDb(): Queryable {
  return {
    query: async () => {
      throw new Error("db caída <script>");
    },
  } as unknown as Queryable;
}

test("T-10 fallback: BD caída no rompe resolveHomeView, default seguro y sin cachear fallo", async () => {
  const events: Array<{ level: string; event: string }> = [];
  const logger = (
    level: string,
    event: string,
  ): void => {
    events.push({ level, event });
  };
  const view = await resolveHomeView({
    db: throwingDb(),
    content: null,
    session: null,
    currency: "BOB",
    currentYear: 2030,
    logger: logger as unknown as typeof import("../../src/lib/log/app-log").logEvent,
  });

  assert.equal(view.sourceVersion, null);
  assert.equal(view.currentYear, 2030);
  assert.deepEqual(
    view.sections.map((s) => s.type),
    ["hero", "promotions", "why_us", "payments"],
  );
  const promotions = view.sections[1];
  assert.equal(promotions.type, "promotions");
  if (promotions.type === "promotions") {
    assert.equal(promotions.status, "error");
    assert.equal(promotions.errorCode, CATALOG_UNAVAILABLE);
    assert.deepEqual(promotions.items, []);
  }
  // Header/footer seguros sin BD: logo fallback, links fijos y año reemplazado.
  assert.equal(view.chrome.header.logo.src, "/brand/logo.jpeg");
  assert.deepEqual(
    view.chrome.header.menu.map((m) => m.href),
    ["/catalogo", "/soporte"],
  );
  assert.equal(view.chrome.header.promo, null);
  assert.equal(view.chrome.header.categories.visible, false);
  assert.deepEqual(
    view.chrome.footer.groups.flatMap((g) => g.links.map((l) => l.href)),
    ["/catalogo", "/soporte", "/login", "/cuenta"],
  );
  assert.equal(
    view.chrome.footer.copyright,
    "© 2030 PlayNexStore. Todos los derechos reservados.",
  );
  assert.ok(view.warnings.some((w) => w.code === "PROMOTIONS_ERROR"));
  assert.ok(events.some((e) => e.event === "home.promotions.error"));
  // Sin HTML crudo en logs.
  assert.equal(JSON.stringify(events).includes("<script>"), false);
});

test("T-10 destinos caídos/restringidos: fallback local, aviso y enlaces rotos omitidos", async () => {
  const content = buildContent({ promoIds: [] });
  const hero = content.sections.find(
    (s): s is Extract<HomeSection, { type: "hero" }> => s.type === "hero",
  );
  assert.ok(hero);
  hero.slides[0].destination = { type: "page", page: "catalogo" };
  content.chrome.header.menu = [
    {
      id: "m-url",
      label: "Externo",
      destination: { type: "url", url: "https://example.com/x" },
    },
    {
      id: "m-prod",
      label: "Producto",
      destination: {
        type: "product",
        productId: "11111111-1111-4111-8111-111111111111",
      },
    },
  ];
  content.chrome.footer.groups[0].links.push({
    label: "Roto",
    destination: { type: "category", categoryId: "no-uuid" },
  });

  const view: HomeViewData = await resolveHomeView({
    db: throwingDb(),
    content,
    session: null,
    currency: "BOB",
    currentYear: 2026,
    logger: (() => {}) as unknown as typeof import("../../src/lib/log/app-log").logEvent,
    resolveDestinations: async () => {
      throw new Error("destinos caídos");
    },
  });

  const heroView = view.sections[0];
  assert.equal(heroView.type, "hero");
  if (heroView.type === "hero") {
    assert.equal(heroView.visible, true);
    assert.equal(heroView.slides[0].href, "/catalogo");
    assert.equal(heroView.slides[0].external, false);
  }
  assert.deepEqual(view.chrome.header.menu, [
    {
      id: "m-url",
      label: "Externo",
      href: "https://example.com/x",
      external: true,
      rel: "noopener noreferrer",
    },
  ]);
  assert.equal(view.chrome.header.promo?.href, "https://example.com/promo");
  assert.equal(view.chrome.header.promo?.external, true);
  assert.deepEqual(view.chrome.footer.groups[0].links, [
    { label: "Producto", href: "/catalogo", external: false },
  ]);
  assert.deepEqual(
    view.chrome.footer.socials.map((s) => s.url),
    ["https://instagram.com/playnex", null],
  );
  assert.ok(view.warnings.some((w) => w.code === "DESTINATIONS_ERROR"));
  assert.equal(
    view.warnings.filter((w) => w.code === "DESTINATION_BROKEN").length,
    2,
  );
});

test("T-10 PG: productos visibles/agotados/ocultos, categorías, precios batch y ≤ presupuesto de queries", async (t) => {
  if (!process.env.DATABASE_URL_TEST) {
    t.skip("DATABASE_URL_TEST ausente");
    return;
  }
  const harness = await import("../../scripts/pg-test-harness.mjs");
  if (!harness.isHappyPathAvailable()) {
    t.skip("PG no disponible");
    return;
  }
  const { url: dbUrl } = await harness.createEphemeralTestDatabase("homeview");
  const pool = new pg.Pool({ connectionString: dbUrl, max: 2 });
  try {
    const activeCat = await pool.query<{ id: string }>(
      `INSERT INTO categories (name, slug, status) VALUES ('Gift Cards', 'gift-cards', 'active') RETURNING id`,
    );
    const hiddenCat = await pool.query<{ id: string }>(
      `INSERT INTO categories (name, slug, status) VALUES ('Oculta', 'oculta', 'hidden') RETURNING id`,
    );
    const visibleProduct = await pool.query<{ id: string }>(
      `INSERT INTO products (category_id, title, slug, description, status, is_featured)
       VALUES ($1, 'Gift Card $10', 'gift-card-10', 'Saldo digital', 'active', true) RETURNING id`,
      [activeCat.rows[0].id],
    );
    const soldOutProduct = await pool.query<{ id: string }>(
      `INSERT INTO products (category_id, title, slug, status)
       VALUES ($1, 'Suscripción', 'suscripcion', 'active') RETURNING id`,
      [activeCat.rows[0].id],
    );
    const hiddenProduct = await pool.query<{ id: string }>(
      `INSERT INTO products (title, slug, status)
       VALUES ('Oculto', 'oculto', 'hidden') RETURNING id`,
    );

    async function insertVariant(
      productId: string,
      amount: string,
      enabled = true,
    ): Promise<string> {
      const result = await pool.query<{ id: string }>(
        `INSERT INTO product_variants
          (product_id, name, fulfillment_type, price_mode, list_price, is_enabled,
           price_client_usd_mode, price_client_usd_amount, price_base_usd)
         VALUES ($1, $2, 'own_stock', 'fixed', 10, $3, 'manual', $4, $4)
         RETURNING id`,
        [productId, `v-${amount}`, enabled, amount],
      );
      return result.rows[0].id;
    }

    const v120 = await insertVariant(visibleProduct.rows[0].id, "120.00");
    const v80 = await insertVariant(visibleProduct.rows[0].id, "80.00");
    const vDisabled = await insertVariant(visibleProduct.rows[0].id, "10.00", false);
    await insertVariant(soldOutProduct.rows[0].id, "50.00");

    let queries = 0;
    const db = {
      query: (...args: Parameters<Queryable["query"]>) => {
        queries += 1;
        return pool.query(...args);
      },
    } as unknown as Queryable;

    const content = buildContent({
      categoryIds: [activeCat.rows[0].id, hiddenCat.rows[0].id],
      promoIds: [
        visibleProduct.rows[0].id,
        hiddenProduct.rows[0].id,
        soldOutProduct.rows[0].id,
      ],
      footerProductId: visibleProduct.rows[0].id,
    });

    const view = await resolveHomeView({
      db,
      content,
      sourceVersion: 3,
      session: customer,
      currency: "BOB",
      currentYear: 2026,
      logger: (() => {}) as unknown as typeof import("../../src/lib/log/app-log").logEvent,
    });

    assert.ok(queries <= 6, `queries=${queries}`);
    assert.equal(view.sourceVersion, 3);
    const promos = view.sections[1];
    assert.equal(promos.type, "promotions");
    if (promos.type === "promotions") {
      assert.equal(promos.status, "ok");
      assert.equal(promos.items.length, 2);
      const [first, second] = promos.items;
      assert.equal(first.ribbon, "Oferta");
      assert.deepEqual(first.product.variantIds, [v120, v80]);
      assert.equal(first.product.variantIds.includes(vDisabled), false);
      assert.equal(first.product.categoryName, "Gift Cards");
      assert.equal(first.product.imageSrc, "/brand/logo.jpeg");
      assert.equal(first.displayPrice.ok, true);
      if (first.displayPrice.ok) {
        const single = await resolveUnitPrice({
          variantId: v80,
          session: customer,
          currency: "BOB",
          pool,
        });
        assert.equal(first.displayPrice.amount, single.amount);
        assert.equal(first.displayPrice.currency, "BOB");
        assert.equal(first.displayPrice.isFrom, true);
      }
      assert.equal(second.product.slug, "suscripcion");
      assert.equal(second.product.isAvailable, false);
      assert.equal(second.product.imageSrc, "/brand/logo.jpeg");
    }
    assert.ok(
      view.warnings.some(
        (w) => w.code === "PRODUCT_HIDDEN" && w.path === "sections.1.items.1",
      ),
    );
    assert.equal(
      view.chrome.header.categories.items.length,
      1,
      "categoría oculta omitida",
    );
    assert.equal(view.chrome.header.categories.items[0].href, "/categoria/gift-cards");
    assert.equal(
      view.chrome.footer.groups[0].links[0].href,
      "/productos/gift-card-10",
    );
    assert.equal(view.chrome.footer.groups[0].links[0].external, false);
    assert.ok(HOME_LIMITS.maxPromoItems >= 2);

    // Bootstrap sin publicada: destacados reales de la BD, sin ribbon.
    const bootstrap = await resolveHomeView({
      db: pool,
      content: null,
      session: null,
      currency: "BOB",
      currentYear: 2026,
      logger: (() => {}) as unknown as typeof import("../../src/lib/log/app-log").logEvent,
    });
    const bootstrapPromos = bootstrap.sections[1];
    assert.equal(bootstrapPromos.type, "promotions");
    if (bootstrapPromos.type === "promotions") {
      assert.equal(bootstrapPromos.items.length, 1);
      assert.equal(bootstrapPromos.items[0].product.id, visibleProduct.rows[0].id);
      assert.equal(bootstrapPromos.items[0].ribbon, null);
    }
    assert.equal(bootstrap.sourceVersion, null);
  } finally {
    await pool.end();
    await harness.dropEphemeralTestDatabase(dbUrl);
  }
});
