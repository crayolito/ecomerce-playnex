/**
 * S13 — PDP móvil: barra fija inferior con stepper de cantidad y total
 * actualizado; selector de paquetes con muchos ítems en bottom sheet con lista
 * desplazable, búsqueda, cierre accesible y foco/teclado.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import { loadComponent, renderToHtml, React } from "../home-editable/render-helper.mjs";
import type { Variant } from "../../data/product-detail.types.ts";

const root = process.cwd();
const read = (path: string): string => readFileSync(resolve(root, path), "utf8");
const { PurchaseBottomBar } = loadComponent(
  "src/features/product-detail/components/purchase-bottom-bar.tsx",
);
const { VariantSelector } = loadComponent(
  "src/features/product-detail/components/variant-selector.tsx",
);
const { VariantBottomSheet } = loadComponent(
  "src/features/product-detail/components/variant-bottom-sheet.tsx",
);

function variant(index: number): Variant {
  return {
    id: `v${index}`,
    name: `Paquete ${index}`,
    price: { amount: `${index * 10}.00`, currency: "BOB" },
    stock: "available",
  };
}

function variants(count: number): Variant[] {
  return Array.from({ length: count }, (_, index) => variant(index + 1));
}

test("S13: barra fija móvil incluye stepper de cantidad y total actualizado", () => {
  const html = renderToHtml(
    React.createElement(PurchaseBottomBar, {
      total: { cents: 5000, currency: "BOB" },
      canContinue: true,
      onContinue: () => {},
      quantity: 2,
      maxQuantity: 5,
      onQuantityChange: () => {},
    }),
  );
  assert.match(html, /data-testid="purchase-bottom-bar"/);
  assert.match(html, /aria-label="Disminuir cantidad"/);
  assert.match(html, /aria-label="Aumentar cantidad"/);
  assert.match(html, /aria-labelledby="purchase-bottom-qty-label"/);
  assert.match(html, /data-testid="purchase-bottom-total"/);
  assert.match(html, /Total:\s*<span[^>]*>Bs 50,00<\/span>/);
  assert.match(html, />2<\/span>/);
  assert.match(html, /Agregar al carrito · Bs 50,00/);
  assert.match(html, /lg:hidden/);

  const source = read(
    "src/features/product-detail/components/product-detail-client.tsx",
  );
  assert.match(source, /quantity=\{quantity\}/);
  assert.match(source, /onQuantityChange=\{setQuantity\}/);
  assert.match(source, /maxQuantity=\{selectedVariant\?\.maxQuantity\}/);
});

test("S13: con muchos paquetes aparece el disparador y la grilla queda para desktop", () => {
  const list = variants(6);
  const html = renderToHtml(
    React.createElement(VariantSelector, {
      variants: list,
      selectedVariantId: "v2",
      onSelect: () => {},
    }),
  );
  assert.match(html, /data-testid="variant-sheet-trigger"/);
  assert.match(html, /aria-haspopup="dialog"/);
  assert.match(html, /aria-controls="variant-bottom-sheet-dialog"/);
  assert.match(html, /Paquete 2/);
  assert.match(html, /data-testid="variant-grid"[^>]*class="[^"]*hidden lg:grid/);
  assert.equal(html.includes("data-testid=\"variant-bottom-sheet\""), false);

  const few = renderToHtml(
    React.createElement(VariantSelector, {
      variants: variants(3),
      selectedVariantId: "v1",
      onSelect: () => {},
    }),
  );
  assert.equal(few.includes("variant-sheet-trigger"), false);
  assert.match(few, /data-testid="variant-grid"[^>]*class="[^"]*grid-cols-2/);
  assert.equal(/data-testid="variant-grid"[^>]*class="[^"]*hidden lg:grid/.test(few), false);
});

test("S13: bottom sheet abierto tiene diálogo, búsqueda, lista y cierre", () => {
  const list = variants(6);
  const html = renderToHtml(
    React.createElement(VariantBottomSheet, {
      open: true,
      variants: list,
      filteredVariants: list,
      selectedVariantId: "v1",
      searchTerm: "",
      onSearchTermChange: () => {},
      onSelect: () => {},
      onClose: () => {},
    }),
  );
  assert.match(html, /role="dialog"/);
  assert.match(html, /aria-modal="true"/);
  assert.match(html, /aria-labelledby="variant-sheet-title"/);
  assert.match(html, /id="variant-bottom-sheet-dialog"/);
  assert.match(html, /data-testid="variant-bottom-sheet-search"/);
  assert.match(html, /placeholder="Buscar paquete"/);
  assert.match(html, /data-testid="variant-sheet-list"/);
  assert.match(html, /overflow-y-auto/);
  assert.match(html, /data-testid="variant-bottom-sheet-close"/);
  assert.match(html, /aria-label="Cerrar selector de paquetes"/);
  assert.match(html, /variant-card-selected/);
  assert.equal((html.match(/data-variant-id=/g) ?? []).length, 6);

  const empty = renderToHtml(
    React.createElement(VariantBottomSheet, {
      open: true,
      variants: list,
      filteredVariants: [],
      selectedVariantId: null,
      searchTerm: "no existe",
      onSearchTermChange: () => {},
      onSelect: () => {},
      onClose: () => {},
    }),
  );
  assert.match(empty, /data-testid="variant-bottom-sheet-empty"/);
  assert.match(empty, /No encontramos paquetes con ese nombre/);
});

test("S13: keyboard/focus del bottom sheet (Escape, Tab atrapado y retorno de foco)", () => {
  const sheet = read(
    "src/features/product-detail/components/variant-bottom-sheet.tsx",
  );
  for (const snippet of [
    'event.key === "Escape"',
    'event.key !== "Tab"',
    "event.shiftKey",
    "last.focus()",
    "first.focus()",
    "searchInputRef.current?.focus()",
    'document.body.style.overflow = "hidden"',
    "document.addEventListener(\"keydown\", onKeyDown)",
  ]) {
    assert.ok(sheet.includes(snippet), `falta ${snippet}`);
  }
  const selector = read("src/features/product-detail/components/variant-selector.tsx");
  assert.match(selector, /triggerRef\.current\?\.focus\(\)/);
  assert.match(selector, /VARIANT_BOTTOM_SHEET_THRESHOLD = 4/);
  assert.match(selector, /normalizeSearch/);
});
