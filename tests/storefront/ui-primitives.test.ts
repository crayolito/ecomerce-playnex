import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { resolve } from "node:path";
import { loadComponent, renderToHtml, React } from "../home-editable/render-helper.mjs";

const { Button, buttonClassName } = loadComponent("src/components/ui/button.tsx");
const { Badge } = loadComponent("src/components/ui/badge.tsx");
const { Field, Input } = loadComponent("src/components/ui/field.tsx");
const { Panel, SelectionBlock } = loadComponent("src/components/ui/surface.tsx");
const { Skeleton, ProductGridSkeleton } = loadComponent("src/components/ui/skeleton.tsx");
const { ProductImage } = loadComponent("src/components/ui/product-image.tsx");

test("Button: primary usa action como fondo y nunca como texto; variantes separadas", () => {
  const primary = renderToHtml(React.createElement(Button, null, "Comprar"));
  assert.match(primary, /background/);
  assert.match(primary, /bg-action/);
  assert.equal(/text-action(?!-)/.test(primary), false);

  for (const variant of ["primary", "outline", "ghost", "danger"]) {
    const cls = buttonClassName(variant);
    assert.equal(typeof cls, "string");
    assert.ok(cls.includes("rounded-md"));
  }
  const danger = buttonClassName("danger");
  assert.match(danger, /bg-danger/);
  assert.match(buttonClassName("outline"), /border/);
});

test("Button con href renderiza link; sin href renderiza button", () => {
  const link = renderToHtml(
    React.createElement(Button, { href: "/catalogo" }, "Ver catálogo"),
  );
  assert.match(link, /<a[^>]*href="\/catalogo"/);
  assert.equal(link.includes("<button"), false);

  const button = renderToHtml(React.createElement(Button, null, "Enviar"));
  assert.match(button, /<button[^>]*type="button"/);
});

test("Badge: tonos reales (no decoración) y sin hex literales", () => {
  const html = renderToHtml(React.createElement(Badge, { tone: "success" }, "Entregado"));
  assert.match(html, /text-success/);
  const src = readFileSync(resolve(process.cwd(), "src/components/ui/badge.tsx"), "utf8");
  assert.equal(/#[0-9a-fA-F]{3,8}\b/.test(src), false);
});

test("Field: label, pista y error accesible; Input con aria-invalid", () => {
  const html = renderToHtml(
    React.createElement(
      Field,
      { label: "Correo", htmlFor: "email", hint: "Te enviamos el código", error: "Correo inválido" },
      React.createElement(Input, { id: "email", "aria-invalid": true }),
    ),
  );
  assert.match(html, /<label[^>]*for="email"[^>]*>Correo/);
  assert.match(html, /role="alert"[^>]*>Correo inválido/);
  assert.match(html, /<input[^>]*id="email"[^>]*aria-invalid="true"/);
  assert.equal(html.includes("Te enviamos el código"), false);
});

test("Panel y SelectionBlock: 3 niveles de superficie sin hover en Panel", () => {
  const panel = renderToHtml(React.createElement(Panel, null, "Contenido"));
  assert.match(panel, /rounded-lg/);
  assert.match(panel, /bg-surface/);
  assert.equal(panel.includes("hover:"), false);

  const selection = renderToHtml(React.createElement(SelectionBlock, null, "Elegido"));
  assert.match(selection, /bg-brand/);
  assert.match(selection, /text-text/);
});

test("Skeleton: grilla con la forma final (2 móvil / 4 desktop, ratio 4:5)", () => {
  const html = renderToHtml(React.createElement(ProductGridSkeleton, { count: 8 }));
  assert.match(html, /grid-cols-2/);
  assert.match(html, /lg:grid-cols-4/);
  assert.match(html, /aspect-\[4\/5\]/);
  assert.equal((html.match(/aspect-\[4\/5\]/g) ?? []).length, 8);

  const single = renderToHtml(React.createElement(Skeleton, { className: "h-4 w-1/2" }));
  assert.match(single, /aria-hidden="true"/);
  assert.match(single, /motion-reduce:animate-none/);
});

test("ProductImage: arte real a sangre; fallback es bloque brand con nombre, nunca el logo", () => {
  const withArt = renderToHtml(
    React.createElement(ProductImage, {
      src: "https://res.cloudinary.com/q8rlmiq8/image/upload/a.jpg",
      alt: "Free Fire",
      name: "Free Fire",
    }),
  );
  assert.match(withArt, /data-has-art="true"/);
  assert.match(withArt, /<img[^>]*src="https:\/\/res\.cloudinary\.com\/q8rlmiq8\/image\/upload\/a\.jpg"/);
  assert.equal(withArt.includes("product-image-fallback"), false);

  for (const missing of ["/brand/logo.jpeg", "", null]) {
    const fallback = renderToHtml(
      React.createElement(ProductImage, { src: missing, alt: "ZonaMovie", name: "ZonaMovie" }),
    );
    assert.match(fallback, /data-has-art="false"/);
    assert.match(fallback, /data-testid="product-image-fallback"/);
    assert.match(fallback, /font-bold/);
    assert.match(fallback, />ZonaMovie</);
    assert.equal(fallback.includes("<img"), false);
    assert.equal(fallback.includes("logo.jpeg"), false);
  }
});

test("íconos: un solo set, tamaños 16/20/24 y un solo grosor 1.75", () => {
  const src = readFileSync(resolve(process.cwd(), "src/components/ui/icons.tsx"), "utf8");
  const strokes = src.match(/strokeWidth:\s*[\d.]+/g) ?? [];
  assert.ok(strokes.length >= 1);
  assert.ok(strokes.every((s) => s === "strokeWidth: 1.75"));
  assert.equal(/#[0-9a-fA-F]{3,8}\b/.test(src), false);
});
