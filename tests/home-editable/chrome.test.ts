import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_HOME_CONTENT } from "../../data/home-editable";
import type { Destination, HomeContent } from "../../data/home-editable.types";
import type { ShopLegalLinksState } from "../../src/features/shop-home/data/legal";
import type { PublishedLegalLink } from "../../src/features/content-pages/data/legal-links";
import {
  loadShopChrome,
  resolveShopChromeData,
} from "../../src/features/shop-home/data/chrome";
import type { ResolvedDestination } from "../../src/features/shop-home/data/destinations";
import type { Queryable } from "../../src/lib/db/queryable";
import type { SessionDTO } from "../../src/lib/session/types";

const C_OK = "55555555-5555-4555-8555-555555555555";

type LogCall = { level: string; event: string; fields: Record<string, unknown> };

function makeLogger() {
  const calls: LogCall[] = [];
  const logger = ((level: string, event: string, fields = {}) => {
    calls.push({ level, event, fields });
  }) as unknown as typeof import("../../src/lib/log/app-log").logEvent;
  return { calls, logger };
}

function fakeDb(handler: (sql: string, params?: unknown[]) => unknown) {
  let queries = 0;
  const db = {
    query: async (sql: string, params?: unknown[]) => {
      queries += 1;
      return handler(sql, params);
    },
  } as unknown as Queryable;
  return { db, queries: () => queries, reset: () => { queries = 0; } };
}

const SNAPSHOT_ROW = {
  default_currency: "USD",
  support_whatsapp: "+591 700-00000",
  qr_enabled: true,
  wallet_enabled: false,
  binance_enabled: true,
  has_rate: true,
  wallet_fx_rate: "10.000000" as string | null,
  wallet_balance_usd: "1255.00" as string | null,
};

const currencyState = {
  adminDefault: "BOB" as const,
  sellable: ["BOB" as const, "USD" as const],
  effective: "BOB" as const,
};

const emptyLegal: ShopLegalLinksState = {
  links: [],
  missing: ["terminos", "privacidad"],
  warning: "faltan",
};

test("T-16 chrome resolución: default seguro sin queries, categorías activas, destinos y {year}", async () => {
  const logger = makeLogger();
  const { db, queries } = fakeDb(() => {
    throw new Error("no debería consultar con default");
  });
  const resolved = await resolveShopChromeData({
    db,
    content: null,
    currencyState,
    supportWhatsapp: "https://wa.me/59170000000",
    legal: emptyLegal,
    walletBalanceUsd: "1255.00",
    currentYear: 2031,
    logger: logger.logger,
  });
  assert.equal(queries(), 0);
  assert.equal(resolved.header.logo.src, "/brand/logo.jpeg");
  assert.equal(resolved.header.categories.visible, false);
  assert.deepEqual(resolved.header.menu.map((link) => link.href), ["/catalogo", "/soporte"]);
  assert.equal(resolved.header.promo, null);
  assert.deepEqual(resolved.header.utilityBar, { enabled: false, messages: [] });
  assert.deepEqual(
    resolved.footer.groups.flatMap((group) => group.links.map((link) => link.href)),
    ["/catalogo", "/soporte", "/login", "/cuenta"],
  );
  assert.equal(resolved.footer.copyright, "© 2031 PlaynexStore. Todos los derechos reservados.");
  assert.equal(resolved.currency.label, "BOB");
  assert.deepEqual(resolved.currency.sellable, ["BOB", "USD"]);
  assert.equal(resolved.walletBalanceUsd, "1255.00");
  assert.equal(resolved.supportWhatsapp, "https://wa.me/59170000000");
  assert.equal(resolved.legalWarning, "faltan");

  const content = structuredClone(DEFAULT_HOME_CONTENT) as HomeContent;
  content.chrome.header.categories = {
    visible: true,
    items: [
      { categoryId: C_OK, icon: "gift", description: "Tarjetas" },
      { categoryId: "66666666-6666-4666-8666-666666666666", icon: "game", description: "Oculta" },
    ],
  };
  content.chrome.header.menu = [
    { id: "m-none", label: "Sin destino", destination: { type: "none" } },
    { id: "m-url", label: "Externo", destination: { type: "url", url: "https://example.com/x" } },
    { id: "m-broken", label: "Roto", destination: { type: "product", productId: C_OK } },
  ];
  content.chrome.header.promo = {
    message: "Promo",
    ctaLabel: "Ver",
    destination: { type: "url", url: "javascript:alert(1)" },
    icon: "gift",
    active: true,
  };
  content.chrome.footer.groups = [
    {
      title: "Legal",
      links: [
        { label: "Términos", destination: { type: "none" } },
        { label: "Roto", destination: { type: "category", categoryId: C_OK } },
      ],
    },
  ];
  content.chrome.footer.socials = [
    { network: "instagram", label: "Instagram", url: "https://instagram.com/playnex" },
    { network: "x", label: "X", url: "http://insecure.example" },
  ];

  const fakeDestinations = async (
    inputs: readonly Destination[],
  ): Promise<ResolvedDestination[]> =>
    inputs.map((input): ResolvedDestination => {
      if (input.type === "none") return { type: "none", href: null };
      if (input.type === "url" && input.url.startsWith("https://")) {
        return { type: "url", href: input.url, external: true, rel: "noopener noreferrer" };
      }
      return { type: "broken", href: null };
    });

  const catDb = fakeDb((sql) => {
    if (sql.includes("FROM categories")) {
      return { rows: [{ id: C_OK, slug: "gift-cards", name: "Gift Cards" }] };
    }
    throw new Error(`sql inesperado: ${sql.slice(0, 30)}`);
  });
  const view = await resolveShopChromeData({
    db: catDb.db,
    content,
    currencyState,
    supportWhatsapp: null,
    legal: emptyLegal,
    walletBalanceUsd: null,
    currentYear: 2030,
    logger: logger.logger,
    resolveDestinations: fakeDestinations,
  });
  assert.equal(catDb.queries(), 1);
  assert.equal(view.header.categories.visible, true);
  assert.deepEqual(view.header.categories.items, [
    {
      id: C_OK,
      label: "Gift Cards",
      href: "/categoria/gift-cards",
      icon: "gift",
      description: "Tarjetas",
    },
  ]);
  assert.deepEqual(
    view.header.menu.map((link) => ({ label: link.label, href: link.href, external: link.external })),
    [
      { label: "Sin destino", href: null, external: false },
      { label: "Externo", href: "https://example.com/x", external: true },
    ],
  );
  assert.equal(view.header.promo, null, "url inválida se descarta");
  assert.deepEqual(view.footer.groups, [
    { title: "Legal", links: [{ label: "Términos", href: null, external: false }] },
  ]);
  assert.deepEqual(view.footer.socials, [
    { network: "instagram", label: "Instagram", url: "https://instagram.com/playnex" },
    { network: "x", label: "X", url: null },
  ]);
  assert.ok(view.warnings.some((w) => w.path === "chrome.header.menu.2.destination"));
  assert.ok(view.warnings.some((w) => w.path === "chrome.header.promo.destination"));
  assert.ok(view.warnings.some((w) => w.path === "chrome.footer.groups.0.links.1.destination"));
  assert.equal(JSON.stringify(view).includes('href="#"'), false);
});

test("T-16 chrome: si la BD falla NO se cae (default seguro, logs y recuperación no cacheada)", async () => {
  const logger = makeLogger();
  const broken = fakeDb(() => {
    throw new Error("db caída postgres://user:secret@host/db <script>");
  });
  const contentWithCat = structuredClone(DEFAULT_HOME_CONTENT) as HomeContent;
  contentWithCat.chrome.header.categories = {
    visible: true,
    items: [{ categoryId: C_OK, icon: "gift", description: "Tarjetas" }],
  };

  const first = await loadShopChrome({
    db: broken.db,
    logger: logger.logger,
    getPublishedHome: async () => {
      throw new Error("contenido caído");
    },
    getSession: async () => {
      throw new Error("sesión caída");
    },
    getShopLegalLinks: async () => {
      throw new Error("legal caído");
    },
    readCurrencyCookie: async () => {
      throw new Error("cookie caída");
    },
    currentYear: 2032,
  });
  const events = logger.calls.map((call) => call.event);
  for (const expected of [
    "home.published.error",
    "home.session.error",
    "home.legal_links.error",
    "home.support.error",
    "home.currency.error",
  ]) {
    assert.ok(events.includes(expected), `falta log ${expected}: ${events.join(",")}`);
  }
  assert.equal(JSON.stringify(logger.calls).includes("secret"), false);
  assert.equal(JSON.stringify(logger.calls).includes("<script>"), false);
  assert.equal(first.header.logo.src, "/brand/logo.jpeg");
  assert.deepEqual(first.header.menu.map((link) => link.href), ["/catalogo", "/soporte"]);
  assert.equal(first.header.categories.visible, false);
  assert.deepEqual(first.footer.groups.flatMap((g) => g.links.map((l) => l.href)), [
    "/catalogo",
    "/soporte",
    "/login",
    "/cuenta",
  ]);
  assert.equal(first.supportWhatsapp, null);
  assert.deepEqual(first.legalLinks, []);
  assert.equal(first.walletBalanceUsd, null);
  assert.equal(first.currency.label, "BOB");
  assert.deepEqual(first.currency.sellable, []);

  // El fallo no queda cacheado: el siguiente request con BD sana recupera.
  const healthy = fakeDb((sql, params) => {
    if (sql.includes("FROM categories")) {
      return { rows: [{ id: C_OK, slug: "gift-cards", name: "Gift Cards" }] };
    }
    assert.match(sql, /FROM wallets w/);
    assert.equal(params?.[0], "u-1");
    return { rows: [{ ...SNAPSHOT_ROW, default_currency: "BOB", wallet_balance_usd: "9.00" }] };
  });
  const recovered = await loadShopChrome({
    db: healthy.db,
    logger: logger.logger,
    getPublishedHome: async () => ({
      version: 4,
      content: contentWithCat,
      publishedAt: "2026-12-14T00:00:00.000Z",
    }),
    getSession: async () => ({ userId: "u-1", role: "customer" } as SessionDTO),
    getShopLegalLinks: async () => ({
      links: [
        { slug: "terminos", label: "Términos", href: "/terminos" },
        { slug: "privacidad", label: "Privacidad", href: "/privacidad" },
      ],
      missing: [],
      warning: null,
    }),
    readCurrencyCookie: async () => "USD",
    currentYear: 2033,
  });
  assert.equal(recovered.header.categories.visible, true);
  assert.equal(recovered.header.categories.items[0].label, "Gift Cards");
  assert.equal(recovered.legalLinks.length, 2);
  assert.equal(recovered.legalWarning, null);
  assert.equal(recovered.walletBalanceUsd, "9.00");
  assert.equal(recovered.currency.label, "USD");
  assert.equal(recovered.footer.copyright, "© 2033 PlaynexStore. Todos los derechos reservados.");
});

test("T-16 snapshot: una query de settings/moneda/soporte/saldo; guest null y logged real", async () => {
  const logger = makeLogger();
  let seenParam: unknown = "unset";
  const snapshotDb = fakeDb((sql, params) => {
    assert.match(sql, /FROM store_settings/);
    assert.match(sql, /FROM wallets w/);
    seenParam = params?.[0];
    return {
      rows: [
        {
          ...SNAPSHOT_ROW,
          wallet_balance_usd: params?.[0] === null ? null : SNAPSHOT_ROW.wallet_balance_usd,
        },
      ],
    };
  });
  const guest = await loadShopChrome({
    db: snapshotDb.db,
    logger: logger.logger,
    getPublishedHome: async () => ({ version: 1, content: DEFAULT_HOME_CONTENT, publishedAt: "2026-12-14T00:00:00Z" }),
    getSession: async () => null,
    getShopLegalLinks: async () => ({ links: [], missing: [], warning: null }),
    readCurrencyCookie: async () => "USD",
  });
  assert.equal(seenParam, null);
  assert.equal(snapshotDb.queries(), 1);
  assert.equal(guest.walletBalanceUsd, null);
  assert.equal(guest.currency.label, "USD", "cookie vendible gana al default USD");
  assert.equal(guest.supportWhatsapp, "https://wa.me/59170000000");

  const logged = await loadShopChrome({
    db: snapshotDb.db,
    logger: logger.logger,
    getPublishedHome: async () => ({ version: 1, content: DEFAULT_HOME_CONTENT, publishedAt: "2026-12-14T00:00:00Z" }),
    getSession: async () => ({ userId: "u-9", role: "customer" } as SessionDTO),
    getShopLegalLinks: async () => ({ links: [], missing: [], warning: null }),
    readCurrencyCookie: async () => "BOB",
  });
  assert.equal(seenParam, "u-9");
  assert.equal(logged.walletBalanceUsd, "1255.00");
  assert.equal(logged.currency.label, "BOB");
  assert.deepEqual(logged.currency.sellable, ["BOB", "USD"]);
});

test("T-16 chrome presupuesto: hit ≤2 queries y miss ≤3 (sin queries de destino con default)", async () => {
  const logger = makeLogger();
  const counter = { queries: 0 };
  const db = {
    query: async () => {
      counter.queries += 1;
      return { rows: [{ ...SNAPSHOT_ROW, wallet_balance_usd: null }] };
    },
  } as unknown as Queryable;
  const content: HomeContent = structuredClone(DEFAULT_HOME_CONTENT);
  const published = { version: 1, content, publishedAt: "2026-12-14T00:00:00Z" };
  const missingPrivacy: ShopLegalLinksState["missing"] = ["privacidad"];
  const legal: ShopLegalLinksState = {
    links: [{ slug: "terminos", label: "Términos", href: "/terminos" }] as PublishedLegalLink[],
    missing: missingPrivacy,
    warning: "falta privacidad",
  };

  // Cache hit de contenido y legal: solo 1 query (snapshot settings).
  counter.queries = 0;
  await loadShopChrome({
    db,
    logger: logger.logger,
    getPublishedHome: async () => published,
    getSession: async () => null,
    getShopLegalLinks: async () => legal,
    readCurrencyCookie: async () => null,
  });
  assert.ok(counter.queries <= 2, `hit queries=${counter.queries}`);
  assert.equal(counter.queries, 1);

  // Cache miss de contenido (1) + legal (1) + snapshot (1) = 3.
  counter.queries = 0;
  await loadShopChrome({
    db,
    logger: logger.logger,
    getPublishedHome: async () => {
      counter.queries += 1;
      return published;
    },
    getSession: async () => null,
    getShopLegalLinks: async () => {
      counter.queries += 1;
      return legal;
    },
    readCurrencyCookie: async () => null,
  });
  assert.ok(counter.queries <= 3, `miss queries=${counter.queries}`);
  assert.equal(counter.queries, 3);
});

test("S6 chrome: país por IP resuelve la moneda sin cookie explícita (BO→BOB, extranjero→USD)", async () => {
  const logger = makeLogger();
  const { db, queries } = fakeDb(() => ({
    rows: [{ ...SNAPSHOT_ROW, default_currency: "BOB", wallet_balance_usd: null }],
  }));
  const baseDeps = {
    db,
    logger: logger.logger,
    getPublishedHome: async () => ({
      version: 1,
      content: DEFAULT_HOME_CONTENT,
      publishedAt: "2026-12-14T00:00:00Z",
    }),
    getSession: async () => null,
    getShopLegalLinks: async () => ({ links: [], missing: [], warning: null }),
    readCurrencyCookie: async () => null,
  };

  const bolivia = await loadShopChrome({
    ...baseDeps,
    readGeoCountry: async () => "BO",
  });
  assert.equal(bolivia.currency.label, "BOB", "país BO → BOB");
  assert.equal(queries(), 1, "el país no agrega queries");

  const foreign = await loadShopChrome({
    ...baseDeps,
    readGeoCountry: async () => "US",
  });
  assert.equal(foreign.currency.label, "USD", "país no-BO → USD aunque el Admin tenga BOB");

  const other = await loadShopChrome({
    ...baseDeps,
    readGeoCountry: async () => "OTHER",
  });
  assert.equal(other.currency.label, "USD");

  const unknown = await loadShopChrome({
    ...baseDeps,
    readGeoCountry: async () => null,
  });
  assert.equal(unknown.currency.label, "USD", "sin país identificable se trata como extranjero");

  const failedGeo = await loadShopChrome({
    ...baseDeps,
    readGeoCountry: async () => {
      throw new Error("geo caído");
    },
  });
  assert.equal(failedGeo.currency.label, "USD", "fallo de geo degrada a extranjero y no rompe");
});

test("T7 chrome: snapshot expone métodos de pago reales habilitados en footer (sin query extra)", async () => {
  const logger = makeLogger();
  let sql = "";
  const { db } = fakeDb((text) => {
    sql = String(text);
    return {
      rows: [
        {
          ...SNAPSHOT_ROW,
          payment_methods: [
            { code: "binance_pay", name: "Binance Pay" },
            { code: "qr_bob", name: "QR en Bolivianos" },
            { code: "wallet", name: "Saldo de la tienda" },
            { code: "desconocido", name: "Otro" },
          ],
        },
      ],
    };
  });
  const chrome = await loadShopChrome({
    db,
    logger: logger.logger,
    getPublishedHome: async () => ({
      version: 1,
      content: DEFAULT_HOME_CONTENT,
      publishedAt: "2026-12-14T00:00:00Z",
    }),
    getSession: async () => null,
    getShopLegalLinks: async () => ({ links: [], missing: [], warning: null }),
    readCurrencyCookie: async () => "BOB",
  });
  assert.match(sql, /payment_methods/);
  // S3: el snapshot público excluye qr_bob aunque la fila venga habilitada.
  assert.deepEqual(chrome.footer.paymentMethods, [
    { code: "binance_pay", name: "Binance Pay" },
    { code: "wallet", name: "Saldo de la tienda" },
  ]);
});
