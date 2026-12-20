/**
 * S12 — login/registro con panel de marca sobrio, sin listado de juegos/arte,
 * y enlace visible «Volver al inicio» hacia `/`.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { loadComponent, renderToHtml, React } from "../home-editable/render-helper.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const read = (...parts: string[]): string => readFileSync(join(root, ...parts), "utf8");

const { MarketingPanel } = loadComponent(
  "src/features/auth-pages/components/marketing-panel.tsx",
);
const { AuthBackHomeLink } = loadComponent(
  "src/features/auth-pages/components/auth-back-home-link.tsx",
);

test("S12: MarketingPanel es un bloque de marca sobrio sin juegos ni arte", () => {
  const html = renderToHtml(
    React.createElement(MarketingPanel, {
      message: {
        title: "Recargas y gift cards de tus juegos",
        subtitle: "Paga con QR o Binance Pay.",
      },
    }),
  );
  assert.match(html, /PlayNexStore/);
  assert.match(html, /Recargas y gift cards/);
  assert.equal(html.includes("auth-games"), false);
  assert.equal(html.includes("<img"), false);
  assert.equal(html.includes("ProductImage"), false);
  assert.equal(html.includes("Cargando juegos"), false);
});

test("S12: AuthBackHomeLink muestra «Volver al inicio» apuntando a /", () => {
  const html = renderToHtml(React.createElement(AuthBackHomeLink, {}));
  assert.match(html, /href="\/"/);
  assert.match(html, /Volver al inicio/);
});

test("S12: login/registro ya no cargan juegos y conservan el enlace visible", () => {
  assert.equal(
    existsSync(join(root, "src/features/auth-pages/data/auth-games.ts")),
    false,
    "el loader de arte de juegos debe desaparecer",
  );
  for (const page of ["login", "register"]) {
    const source = read("src/app/(auth)", page, "page.tsx");
    assert.equal(source.includes("loadAuthGameArt"), false, page);
    assert.equal(source.includes("auth-games"), false, page);
    assert.equal(source.includes("games="), false, page);
  }
  const marketing = read("src/features/auth-pages/components/marketing-panel.tsx");
  assert.equal(/games/i.test(marketing), false, "el panel no acepta listado de juegos");
  for (const form of ["login-form.tsx", "register-form.tsx"]) {
    const source = read("src/features/auth-pages/components", form);
    assert.equal(source.includes("AuthBackHomeLink"), true, form);
  }
});
