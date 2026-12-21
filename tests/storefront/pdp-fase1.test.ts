/**
 * UI-009, UI-010, UI-011, UI-012, UI-014 — PDP: descripción legacy limpia,
 * tabs accesibles y sin vacíos, campos humanos con teclado numérico y CTA con monto.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import { loadComponent, renderToHtml, React } from "../home-editable/render-helper.mjs";
import { normalizeLegacyDescriptionText } from "../../src/features/product-detail/lib/legacy-description.ts";
import type { Product, RequiredField } from "../../data/product-detail.types.ts";

const { ProductInfo } = loadComponent(
  "src/features/product-detail/components/product-info.tsx",
);
const { ProductHero } = loadComponent(
  "src/features/product-detail/components/product-hero.tsx",
);
const { RequiredFieldsForm } = loadComponent(
  "src/features/product-detail/components/required-fields-form.tsx",
);
const { PurchaseBox } = loadComponent(
  "src/features/product-detail/components/purchase-box.tsx",
);
const { PurchaseBottomBar } = loadComponent(
  "src/features/product-detail/components/purchase-bottom-bar.tsx",
);

function baseProduct(overrides: Partial<Product> = {}): Product {
  return {
    id: "p1",
    slug: "prod-gift",
    name: "Gift Card",
    category: "Gift Cards",
    imageSrc: "/placeholders/slide-gift.svg",
    imageAlt: "Gift",
    imageWidth: 1200,
    imageHeight: 400,
    description: "Descripción",
    howItWorks: "",
    terms: "",
    variants: [],
    requiredFields: [],
    ...overrides,
  };
}

test("UI-009: normaliza HTML legacy sin mostrar <br> literales ni ejecutar tags", () => {
  assert.equal(
    normalizeLegacyDescriptionText(
      "Hola<br><br>mundo <script>alert(1)</script><b>fin</b> &amp; más",
    ),
    "Hola mundo fin & más",
  );
  assert.equal(normalizeLegacyDescriptionText("A&lt;br&gt;B"), "A B");
  assert.equal(normalizeLegacyDescriptionText("<p>Uno</p><p>Dos</p>"), "Uno Dos");
  assert.equal(normalizeLegacyDescriptionText("   "), "");
});

test("UI-009 / UI-011: ProductInfo muestra descripción limpia y oculta tabs vacíos", () => {
  const html = renderToHtml(
    React.createElement(ProductInfo, {
      product: baseProduct({
        description: "Recarga<br><br>instantánea para tu cuenta",
        howItWorks: "   ",
        terms: "",
      }),
    }),
  );
  assert.match(html, /Recarga instantánea para tu cuenta/);
  assert.equal(html.includes("&lt;br"), false);
  assert.equal(html.includes("<br"), false);
  assert.match(html, /Descripción/);
  assert.equal(html.includes("Cómo funciona / Cómo canjear"), false);
  assert.equal(html.includes("Términos y condiciones"), false);
});

test("UI-010: tabs con patrón ARIA y navegación por teclado completa", () => {
  const source = readFileSync(
    resolve(process.cwd(), "src/features/product-detail/components/product-info.tsx"),
    "utf8",
  );
  for (const snippet of [
    'role="tablist"',
    'role="tab"',
    'role="tabpanel"',
    'aria-selected={isActive}',
    'aria-controls={`panel-${tab.id}`}',
    'tabIndex={isActive ? 0 : -1}',
    'event.key === "ArrowRight"',
    'event.key === "ArrowLeft"',
    'event.key === "Home"',
    'event.key === "End"',
    "event.preventDefault()",
    "tabRefs.current[index]?.focus()",
  ]) {
    assert.ok(source.includes(snippet), `falta ${snippet}`);
  }

  const html = renderToHtml(
    React.createElement(ProductInfo, {
      product: baseProduct({
        description: "Desc",
        howItWorks: "Cómo",
        terms: "Términos",
      }),
    }),
  );
  assert.match(html, /role="tablist"/);
  assert.match(html, /id="panel-description"/);
  assert.match(html, /id="panel-how"/);
  assert.match(html, /id="panel-terms"/);
  assert.match(html, /id="tab-description"[^>]*aria-selected="true"/);
  assert.match(html, /id="tab-how"[^>]*tabindex="-1"/);
});

test("UI-012: campos del proveedor con labels humanos, ayuda, ejemplo y error específico", () => {
  const fields: RequiredField[] = [
    { id: "player_id", label: "player_id", required: true, placeholder: "" },
    { id: "server", label: "Server", required: true, placeholder: "" },
    { id: "server_id", label: "server_id", required: true, placeholder: "" },
  ];
  const html = renderToHtml(
    React.createElement(RequiredFieldsForm, {
      fields,
      values: {},
      touched: { player_id: true, server: true, server_id: true },
      onChange: () => {},
      onBlur: () => {},
    }),
  );
  assert.match(html, />ID de jugador/);
  assert.equal(/player_id\s*</.test(html), false);
  assert.match(html, /Lo encuentras en tu perfil del juego/);
  assert.match(html, /placeholder="Ej: 123456789"/);
  assert.match(html, /inputmode="numeric"/i);
  assert.match(html, /pattern="\[0-9\]\*"/);
  assert.match(html, /Ingresa tu ID de jugador\./);
  assert.match(html, /border-danger/);
  assert.match(html, /text-danger/);
  assert.equal(html.includes("border-action"), false);
  assert.equal(html.includes("text-action-text"), false);
  assert.match(html, /text-base[^"]*sm:text-sm/);
  assert.match(html, />Servidor/);
  assert.match(html, /placeholder="Ej: EU, NA o 1234"/);
});

test("S3: PDP exige todos los campos requeridos sin bloquear por formato nativo", () => {
  const fields: RequiredField[] = [
    { id: "contact_email", label: "Correo", required: true, inputType: "email" },
    { id: "amount", label: "Monto", required: true, inputType: "number" },
  ];
  const product = baseProduct({
    requiredFields: fields,
    variants: [
      {
        id: "v1",
        name: "Recarga",
        price: { amount: "25.00", currency: "BOB" },
        stock: "available",
        maxQuantity: 5,
      },
    ],
  });

  const renderBox = (fieldValues: Record<string, string>) =>
    renderToHtml(
      React.createElement(PurchaseBox, {
        product,
        selectedVariant: product.variants[0],
        quantity: 1,
        fieldValues,
        fieldTouched: {},
        onContinue: () => {},
        onQuantityChange: () => {},
        onFieldChange: () => {},
        onFieldBlur: () => {},
      }),
    );

  const missing = renderBox({ contact_email: "correo@ejemplo.com" });
  assert.match(missing, /data-testid="pdp-missing-required-fields"/);
  assert.match(missing, /Completá los campos obligatorios para agregar al carrito/);
  assert.match(missing, /Monto/);
  assert.equal(/<form[\s>]/.test(missing), false);
  const missingCtaStart = missing.lastIndexOf("<button", missing.indexOf("Agregar al carrito"));
  assert.ok(missingCtaStart >= 0);
  assert.match(missing.slice(missingCtaStart, missing.indexOf(">", missingCtaStart) + 1), /disabled/);

  const filledInvalidFormat = renderBox({
    contact_email: "no-es-un-email",
    amount: "doce",
  });
  assert.equal(filledInvalidFormat.includes("pdp-missing-required-fields"), false);
  const filledCtaStart = filledInvalidFormat.lastIndexOf(
    "<button",
    filledInvalidFormat.indexOf("Agregar al carrito"),
  );
  assert.ok(filledCtaStart >= 0);
  assert.equal(
    / disabled(?:=""|[\s>])/.test(
      filledInvalidFormat.slice(
        filledCtaStart,
        filledInvalidFormat.indexOf(">", filledCtaStart) + 1,
      ),
    ),
    false,
  );
});

test("UI-014: CTA del PDP y bottom bar muestran monto", () => {
  const product = baseProduct({
    requiredFields: [],
    variants: [
      {
        id: "v1",
        name: "1000 coins",
        price: { amount: "25.00", currency: "BOB" },
        stock: "available",
      },
    ],
  });
  const html = renderToHtml(
    React.createElement(PurchaseBox, {
      product,
      selectedVariant: product.variants[0],
      quantity: 1,
      fieldValues: {},
      fieldTouched: {},
      onContinue: () => {},
      onQuantityChange: () => {},
      onFieldChange: () => {},
      onFieldBlur: () => {},
    }),
  );
  assert.match(html, /Agregar al carrito · Bs 25,00/);
  assert.equal(/>\s*Continuar\s*</.test(html), false);

  const bar = renderToHtml(
    React.createElement(PurchaseBottomBar, {
      total: { cents: 6925, currency: "BOB" },
      canContinue: true,
      onContinue: () => {},
    }),
  );
  assert.match(bar, /Agregar al carrito · Bs 69,25/);
});


test("S5 ajustes-dic20: el hero usa la imagen de la categoría como fondo decorativo cuando existe", () => {
  const withArt = renderToHtml(
    React.createElement(ProductHero, {
      product: baseProduct({
        categoryImageSrc: "https://res.cloudinary.com/demo/image/upload/categoria.jpg",
      }),
    }),
  );
  assert.match(withArt, /data-has-category-art="true"/);
  assert.match(withArt, /data-testid="product-category-backdrop"/);
  assert.match(withArt, /categoria\.jpg/);
  const withoutArt = renderToHtml(React.createElement(ProductHero, { product: baseProduct() }));
  assert.match(withoutArt, /data-has-category-art="false"/);
  assert.equal(withoutArt.includes("product-category-backdrop"), false);
  const queries = readFileSync(
    resolve(process.cwd(), "src/features/product-detail/lib/product-queries.ts"),
    "utf8",
  );
  assert.match(queries, /\$\{PRODUCT_COVER_IMAGE_URL_SQL\} AS category_image_url/);
  assert.match(queries, /coverCategoryLateralJoinSql\("c"\)/);
});
