import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import { loadComponent, renderToHtml, React } from "./render-helper.mjs";

const { StoreHeader } = loadComponent(
  "src/features/shop-home/components/store-header.tsx",
);

const categories = [
  { id: "c1", label: "Gift Cards", href: "/categoria/gift-cards", icon: "gift", description: "Tarjetas" },
  { id: "c2", label: "Streaming", href: "/categoria/streaming", icon: "stream", description: "Cine" },
  { id: "c3", label: "Recargas", href: "/categoria/recargas", icon: "phone", description: "Móvil" },
  { id: "c4", label: "Juegos", href: "/categoria/juegos", icon: "game", description: "Gaming" },
  { id: "c5", label: "Quinta", href: "/categoria/quinta", icon: "wallet", description: "Extra" },
];

function renderHeader(overrides: Record<string, unknown> = {}): string {
  return renderToHtml(
    React.createElement(StoreHeader, {
      categories,
      currencyLabel: "BOB",
      sellableCurrencies: ["BOB", "USD"],
      walletBalanceUsd: null,
      cartCount: 0,
      promo: null,
      menu: [],
      logo: null,
      logoAlt: "PlaynexStore",
      ...overrides,
    }),
  );
}

test("T-14 header: categorías en orden, tope 3 + Ver todas /catalogo y bloque oculto si vacío", () => {
  const html = renderHeader();
  const order = ["Gift Cards", "Streaming", "Recargas", "Ver todas"].map(
    (label) => html.indexOf(label),
  );
  assert.ok(order.every((index) => index >= 0));
  for (let i = 1; i < order.length; i += 1) {
    assert.ok(order[i - 1] < order[i], "mantiene el orden de categorías");
  }
  assert.equal(html.includes("Juegos"), false, "tope 3");
  assert.equal(html.includes("Quinta"), false, "tope 3");
  assert.match(html, /href="\/catalogo"[^>]*data-testid="header-see-all-categories"|data-testid="header-see-all-categories"[^>]*href="\/catalogo"/);
  assert.match(html, /href="\/categoria\/gift-cards"/);

  const hidden = renderHeader({ categories: [] });
  assert.equal(hidden.includes("header-category-nav"), false);
  assert.equal(hidden.includes("Ver todas"), false);
});

test("T-14 header: menú ≤6, destino none sin anchor, externo con rel y javascript descartado", () => {
  const menu = [
    { id: "m1", label: "Uno", href: "/catalogo", external: false },
    { id: "m2", label: "Dos", href: "https://example.com/x", external: true },
    { id: "m3", label: "Sin destino", href: null, external: false },
    { id: "m4", label: "Malo", href: "javascript:alert(1)", external: false },
    { id: "m5", label: "Cinco", href: "/soporte", external: false },
    { id: "m6", label: "Seis", href: "/login", external: false },
    { id: "m7", label: "Séptimo", href: "/cuenta", external: false },
  ];
  const html = renderHeader({ menu });
  assert.equal(html.includes("Séptimo"), false, "tope 6 links");
  assert.equal(html.includes("javascript:"), false);
  assert.equal(html.includes('href="#"'), false);
  assert.match(html, /href="https:\/\/example\.com\/x"[^>]*rel="noopener noreferrer"/);
  const sinDestino = html.slice(html.indexOf("Sin destino") - 120, html.indexOf("Sin destino") + 20);
  assert.equal(sinDestino.includes("<a "), false, "none se renderiza como texto");
  assert.match(html, /<span[^>]*>Sin destino<\/span>/);
  assert.match(html, /<span[^>]*>Malo<\/span>/);
});

test("T-14 header: promo activa/inactiva, solo mensaje sin CTA ni anchor (S6)", () => {
  const active = renderHeader({
    promo: {
      id: "promo-1",
      message: "Envío digital inmediato",
      ctaLabel: "Ver oferta",
      href: "https://example.com/oferta",
      external: true,
      icon: "gift",
      active: true,
    },
  });
  assert.match(active, /data-testid="header-promo-banner"/);
  assert.match(active, /Envío digital inmediato/);
  assert.equal(active.includes("Ver oferta"), false, "sin CTA visible");
  assert.equal(active.includes("https://example.com/oferta"), false, "sin enlace");
  assert.equal(active.includes("header-promo-cta-text"), false, "sin texto de CTA");

  const inactive = renderHeader({
    promo: {
      id: "promo-2",
      message: "No visible",
      ctaLabel: "Nunca",
      href: "/catalogo",
      icon: "gift",
      active: false,
    },
  });
  assert.equal(inactive.includes("header-promo-banner"), false);
  assert.equal(inactive.includes("No visible"), false);

  const noHref = renderHeader({
    promo: {
      id: "promo-3",
      message: "Sin destino",
      ctaLabel: "CTA texto",
      href: null,
      icon: "gift",
      active: true,
    },
  });
  assert.match(noHref, /Sin destino/);
  assert.equal(noHref.includes("CTA texto"), false, "sin CTA");
  assert.equal(noHref.includes("href=\"#\""), false);
});

test("T-14 header: logo/alt/fallback, saldo null oculto vs real, moneda efectiva y carrito", () => {
  const custom = renderHeader({
    logo: { src: "/brand/logo.jpeg", width: 1254, height: 1254, alt: "Logo custom" },
    logoAlt: "Alt del header",
    walletBalanceUsd: null,
    currencyLabel: "USD",
    sellableCurrencies: ["BOB", "USD"],
    cartCount: 3,
  });
  assert.match(custom, /src="\/brand\/logo\.jpeg"[^>]*data-testid="header-logo"/);
  assert.match(custom, /width="1254" height="1254"/);
  assert.match(custom, /alt="Alt del header"/);
  assert.equal(custom.includes("header-wallet-balance"), false, "guest sin saldo");
  assert.equal(custom.includes("Bs "), false, "no inventa 125_500");
  // S5: selector de moneda propio (sin <select> nativo), con trigger accesible.
  assert.match(custom, /data-testid="header-currency-trigger"[^>]*>USD</);
  assert.match(custom, /aria-haspopup="listbox"/);
  assert.equal(custom.includes("<select"), false, "sin select nativo");
  assert.match(custom, />3<\/span>/);
  // S5: el buscador expandido tiene botón visible de cierre.
  assert.match(custom, /aria-label="Cerrar búsqueda"/);

  const wallet = renderHeader({ walletBalanceUsd: "125.50", walletFxRate: "10" });
  assert.match(wallet, /data-testid="header-wallet-balance"[^>]*>Bs 1\.255,00</);
  const walletUsd = renderHeader({ currencyLabel: "USD", walletBalanceUsd: "125.50", walletFxRate: "10" });
  assert.match(walletUsd, /data-testid="header-wallet-balance"[^>]*>USD 125,50</);
  const walletNoRate = renderHeader({ sellableCurrencies: [], walletBalanceUsd: "125.50", walletFxRate: null });
  assert.match(walletNoRate, /USD 125,50/);
  assert.match(walletNoRate, /No hay tipo de cambio disponible/);

  const singleCurrency = renderHeader({
    currencyLabel: "BOB",
    sellableCurrencies: [],
  });
  assert.match(singleCurrency, /aria-label="Moneda: BOB"/);
  assert.equal(singleCurrency.includes("<select"), false);
  assert.match(
    singleCurrency,
    /aria-label="Moneda: BOB"[^>]*class="[^"]*inline-flex[^"]*items-center[^"]*justify-center/,
  );

  const source = readFileSync(
    resolve(process.cwd(), "src/features/shop-home/components/store-header.tsx"),
    "utf8",
  );
  assert.match(source, /\/brand\/logo\.jpeg/);
  assert.match(source, /onError=\{\(\) =>/);
  assert.match(source, /setLogoFailed\(true\)/);
  assert.equal(source.includes("<select"), false, "moneda sin select nativo (desktop y móvil)");
  assert.match(source, /role="listbox"/);
  assert.match(source, /storeCurrencyPreference\(/);
  assert.match(source, /event\.key === "Escape"/);
  assert.match(source, /aria-label="Cerrar búsqueda"/);
});

test("T-14 header: utility bar apagada por default; enabled+messages la muestra", () => {
  const offByDefault = renderHeader();
  assert.equal(offByDefault.includes("header-utility-bar"), false);
  assert.equal(offByDefault.includes("Entrega instantánea"), false);

  const disabled = renderHeader({
    utilityBar: { enabled: false, messages: ["Entrega instantánea 24/7"] },
  });
  assert.equal(disabled.includes("header-utility-bar"), false);

  const empty = renderHeader({
    utilityBar: { enabled: true, messages: [] },
  });
  assert.equal(empty.includes("header-utility-bar"), false);

  const on = renderHeader({
    utilityBar: {
      enabled: true,
      messages: ["Entrega instantánea 24/7", "Pago seguro"],
    },
  });
  assert.match(on, /data-testid="header-utility-bar"/);
  assert.match(on, /Entrega instantánea 24\/7/);

  const utilitySource = readFileSync(
    resolve(process.cwd(), "src/features/shop-home/components/header-utility-bar.tsx"),
    "utf8",
  );
  assert.equal(utilitySource.includes("UTILITY_MESSAGES"), false);
  assert.equal(utilitySource.includes("Entrega instantánea"), false);
});

test("T-14 header: drawer móvil accesible (teclado/foco/scroll), sin imports de mocks", () => {
  const source = readFileSync(
    resolve(process.cwd(), "src/features/shop-home/components/store-header.tsx"),
    "utf8",
  );
  for (const snippet of [
    "aria-expanded={isMenuOpen}",
    "aria-controls={menuId}",
    'role="dialog"',
    'aria-modal="true"',
    "overflow-y-auto",
    'event.key === "Escape"',
    'event.key !== "Tab"',
    "menuButtonRef.current?.focus()",
    'onClick={closeMenu}',
  ]) {
    assert.ok(source.includes(snippet), `falta ${snippet}`);
  }
  assert.equal(source.includes("data/shop-home"), false);
  for (const file of ["category-nav.tsx", "promo-banner.tsx", "header-utility-bar.tsx"]) {
    const content = readFileSync(
      resolve(process.cwd(), "src/features/shop-home/components", file),
      "utf8",
    );
    assert.equal(content.includes("data/shop-home"), false, `${file} sin mocks`);
    assert.equal(content.includes('href="#"'), false, `${file} sin href="#"`);
  }
  assert.equal(source.includes("125_500"), false);
});
