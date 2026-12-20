/**
 * UI-006, UI-007, UI-021, UI-022, UI-023, UI-025, UI-034, UI-037 —
 * tokens de error semánticos, sesión en header, shell de cuenta completo y
 * accesible, inputs de 16px en móvil, estados vacíos accionables y copy/SEO.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import { loadComponent, renderToHtml, React } from "../home-editable/render-helper.mjs";

const { StoreHeader } = loadComponent(
  "src/features/shop-home/components/store-header.tsx",
);
const { CuentaShell } = loadComponent(
  "src/features/cuenta/components/cuenta-shell.tsx",
);
const { SupportChannelsSection } = loadComponent(
  "src/features/support/components/support-channels-section.tsx",
);
const { SupportRequestsList } = loadComponent(
  "src/features/cuenta/components/support/support-requests-list.tsx",
);
const { EmptyCart } = loadComponent(
  "src/features/cart-view/components/empty-cart.tsx",
);

const root = process.cwd();
const read = (path: string) => readFileSync(resolve(root, path), "utf8");

function headerHtml(hasSession?: boolean): string {
  return renderToHtml(
    React.createElement(StoreHeader, {
      hasSession,
      categories: [{ id: "c1", slug: "gift-cards", name: "Gift Cards" }],
      currencyLabel: "Bs",
      sellableCurrencies: ["Bs", "USD"],
      walletBalanceCentavos: null,
      menu: [{ id: "m1", label: "Catálogo", href: "/catalogo" }],
      utilityBar: { enabled: true, messages: ["Atención por WhatsApp"] },
    }),
  );
}

test("UI-023: header dice Iniciar sesión sin sesión y Mi cuenta con sesión", () => {
  const anon = headerHtml(false);
  assert.match(anon, />Iniciar sesión</);
  assert.equal(anon.includes(">Login<"), false);
  assert.match(anon, /href="\/login"[^>]*>Iniciar sesión</);
  assert.match(anon, /data-testid="header-mobile-account"/);
  assert.match(anon, /aria-label="Iniciar sesión"/);

  const authed = headerHtml(true);
  assert.match(authed, />Mi cuenta</);
  assert.equal(authed.includes(">Iniciar sesión<"), false);
  assert.match(authed, /href="\/cuenta"[^>]*>Mi cuenta</);
  assert.match(authed, /data-testid="header-mobile-account"/);
  assert.match(authed, /aria-label="Mi cuenta"/);
});

test("UI-023: shop layout deriva hasSession de la sesión del servidor", () => {
  const layout = read("src/app/(shop)/layout.tsx");
  assert.match(layout, /hasSession=\{chrome\.header\.hasSession === true\}/);
  const chrome = read("src/features/shop-home/data/chrome.ts");
  assert.match(chrome, /hasSession:\s*Boolean\(session\)/);
});

test("UI-022: menú de cuenta incluye todas las secciones y volver a la tienda", () => {
  const html = renderToHtml(
    React.createElement(CuentaShell, {
      fullName: "Ada",
      email: "ada@example.com",
      avatarSrc: "/michis/michi1.jpg",
    }, React.createElement("p", null, "contenido")),
  );
  for (const [href, label] of [
    ["/cuenta", "Resumen"],
    ["/cuenta/ordenes", "Órdenes"],
    ["/cuenta/soporte-garantias", "Soporte y Garantías"],
    ["/cuenta/billetera", "Billetera"],
    ["/cuenta/ajustes", "Ajustes"],
  ] as const) {
    assert.match(html, new RegExp(`href="${href}"[^>]*>${label}<`));
  }
  assert.match(html, /href="\/"[^>]*>Volver a la tienda</);
  assert.equal(html.includes("←"), false, "el enlace de retorno no muestra flecha");
  assert.equal(html.includes("/cuenta/giftcards"), false, "Gift Cards ya no está en la navegación de cuenta");
});

test("UI-022: drawer móvil de cuenta tiene ARIA, focus trap y Escape", () => {
  const source = read("src/features/cuenta/components/cuenta-shell.tsx");
  for (const snippet of [
    'aria-expanded={mobileOpen}',
    'aria-controls="cuenta-mobile-drawer"',
    'role="dialog"',
    'aria-modal="true"',
    'event.key === "Escape"',
    'event.key !== "Tab"',
    "event.shiftKey",
    "menuButtonRef.current?.focus()",
  ]) {
    assert.ok(source.includes(snippet), `falta ${snippet}`);
  }
});

test("UI-006: errores de formulario usan danger y no azul", () => {
  const files = [
    "src/features/auth-pages/components/login-form.tsx",
    "src/features/auth-pages/components/register-form.tsx",
    "src/features/auth-pages/components/password-input.tsx",
    "src/features/auth-pages/components/phone-input.tsx",
    "src/features/cuenta/components/profile-form.tsx",
    "src/features/cuenta/components/password-form.tsx",
    "src/features/cuenta/components/password-reset-form.tsx",
    "src/features/checkout/components/discount-code.tsx",
    "src/features/checkout/components/account-step.tsx",
    "src/features/checkout/components/checkout-payment-client.tsx",
    "src/components/turnstile/TurnstileSlotView.tsx",
  ];
  for (const file of files) {
    const source = read(file);
    assert.equal(
      /border-action[^"]*["`][^>]*role="alert"|error[^"]*border-action/.test(source),
      false,
      `${file} conserva borde/error azul`,
    );
    assert.ok(source.includes("border-danger") || source.includes("text-danger"), `${file} no usa danger`);
  }
  const login = read("src/features/auth-pages/components/login-form.tsx");
  assert.equal(login.includes("text-action-text"), true); // links siguen en action
  assert.equal(/border-action/.test(login), false);
});

test("UI-007: la clase inexistente shadow-elevate fue reemplazada", () => {
  const files = [
    "src/features/shop-home/components/store-header.tsx",
    "src/features/admin/components/admin-category-combobox.tsx",
    "src/features/admin/components/admin-late-payments-panel.tsx",
    "src/features/admin/components/admin-manual-order-modal.tsx",
  ];
  for (const file of files) {
    const source = read(file);
    assert.equal(/["`][^"`]*\bshadow-elevate\b(?!-)[^"`]*["`]/.test(source), false, file);
  }
  const header = read("src/features/shop-home/components/store-header.tsx");
  assert.ok(header.includes("shadow-elevate-lg"));
});

test("UI-025: inputs de auth, cuenta, checkout y header usan 16px en móvil", () => {
  const files = [
    "src/features/auth-pages/components/login-form.tsx",
    "src/features/auth-pages/components/register-form.tsx",
    "src/features/auth-pages/components/phone-input.tsx",
    "src/features/cuenta/components/profile-form.tsx",
    "src/features/cuenta/components/password-form.tsx",
    "src/features/cuenta/components/access-methods.tsx",
    "src/features/checkout/components/discount-code.tsx",
    "src/features/checkout/components/checkout-payment-client.tsx",
    "src/features/checkout/components/order-recover-client.tsx",
    "src/features/shop-home/components/store-header.tsx",
    "src/features/chat/components/chat-thread.tsx",
    "src/features/chat/components/guest-support-panel.tsx",
  ];
  for (const file of files) {
    const source = read(file);
    if (!/(<input|<select|<textarea)/.test(source)) continue;
    assert.ok(source.includes("text-base"), `${file} sin text-base`);
  }
  const header = read("src/features/shop-home/components/store-header.tsx");
  assert.match(header, /<input[\s\S]{0,1200}?text-base[\s\S]{0,120}?sm:text-sm/);
});

test("UI-021 / UI-037: estados vacíos con acción concreta y sin jerga", () => {
  const support = renderToHtml(
    React.createElement(SupportChannelsSection, { channels: [] }),
  );
  assert.match(support, /Estamos habilitando los canales de atención/);
  assert.match(support, /href="\/cuenta\/ordenes"/);
  assert.match(support, /href="\/catalogo"/);
  assert.equal(support.includes("canales configurados"), false);

  const requests = renderToHtml(
    React.createElement(SupportRequestsList, { requests: [] }),
  );
  assert.match(requests, /href="\/cuenta\/ordenes"/);
  assert.match(requests, /Ver mis órdenes/);

  const wallet = read("src/app/(cuenta)/cuenta/billetera/page.tsx");
  assert.match(wallet, /data-testid="wallet-ledger-empty"/);
  assert.match(wallet, /href="\/catalogo"/);
  assert.match(wallet, /Explorar catálogo/);
});

test("UI-034: español unificado, SEO real y footer sin texto genérico", () => {
  const layout = read("src/app/layout.tsx");
  assert.match(layout, /Gift cards y recargas para juegos en Bolivia, pago por QR y Binance Pay/);
  const shopHome = read("data/shop-home.ts");
  assert.equal(shopHome.includes("productos digitales genéricos"), false);
  assert.match(shopHome, /gift cards y recargas para juegos en Bolivia/);

  const footer = read("src/features/auth-pages/components/auth-support-footer.tsx");
  assert.equal(footer.includes("Help Center"), false);
  assert.match(footer, /Centro de ayuda/);

  const logoText = read("src/features/shop-home/components/store-header.tsx");
  assert.equal(/>Login</.test(logoText), false);

  const cartEmpty = renderToHtml(React.createElement(EmptyCart));
  assert.equal(cartEmpty.includes("productos digitales"), false);
});
