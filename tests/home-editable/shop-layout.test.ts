import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import { loadComponent, renderToHtml, React } from "./render-helper.mjs";

const { SkipLink } = loadComponent(
  "src/features/shop-home/components/skip-link.tsx",
);
const { CheckoutLegalNotice } = loadComponent(
  "src/features/checkout/components/checkout-legal-notice.tsx",
);

test("T-16 layout único, skip link, páginas hijas sin chrome ni mocks y no-store", () => {
  const layout = readFileSync(resolve(process.cwd(), "src/app/(shop)/layout.tsx"), "utf8");
  assert.match(layout, /export const dynamic = "force-dynamic"/);
  assert.match(layout, /await Promise\.all\(\[[\s\S]*?getShopChrome\(\)/);
  assert.match(layout, /<SkipLink \/>/);
  assert.match(layout, /<StoreHeader/);
  assert.match(layout, /<StoreFooter/);
  assert.match(layout, /id="contenido"/);
  assert.equal((layout.match(/<main/g) ?? []).length, 1);
  assert.equal(layout.includes("shopHomeMocks"), false);

  const skip = renderToHtml(React.createElement(SkipLink));
  assert.match(skip, /href="#contenido"/);
  assert.match(skip, /Saltar al contenido/);
  assert.match(skip, /sr-only/);
  assert.match(skip, /focus:not-sr-only/);

  const shopDir = resolve(process.cwd(), "src/app/(shop)");
  const pageFiles = [
    "page.tsx",
    "catalogo/page.tsx",
    "categoria/[slug]/page.tsx",
    "productos/[slug]/page.tsx",
    "carrito/page.tsx",
    "checkout/page.tsx",
    "checkout/pago/page.tsx",
    "checkout/pago/[token]/qr/page.tsx",
    "pedido/[token]/page.tsx",
    "pedido/recuperar/page.tsx",
    "soporte/page.tsx",
  ];
  for (const rel of pageFiles) {
    const source = readFileSync(resolve(shopDir, rel), "utf8");
    assert.equal(source.includes("StoreHeader"), false, `${rel} no importa StoreHeader`);
    assert.equal(source.includes("StoreFooter"), false, `${rel} no importa StoreFooter`);
    assert.equal(source.includes("shopHomeMocks"), false, `${rel} sin mocks de chrome`);
    assert.equal(/<main[\s>]/.test(source), false, `${rel} sin main propio`);
  }
  const soporte = readFileSync(resolve(shopDir, "soporte/page.tsx"), "utf8");
  assert.match(soporte, /supportMocks/);
  assert.match(soporte, /getSupportContact/);
  const checkout = readFileSync(resolve(shopDir, "checkout/page.tsx"), "utf8");
  assert.match(checkout, /loadEnabledPaymentRowsSafe/);
  assert.match(checkout, /getShopLegalLinks\(\)/);

  const notice = (terms: string | null, privacy: string | null) =>
    renderToHtml(
      React.createElement(CheckoutLegalNotice, { termsHref: terms, privacyHref: privacy }),
    );
  const both = notice("/terminos", "/privacidad");
  assert.match(both, /Al continuar aceptas\s+los\s+<a href="\/terminos"/);
  assert.match(both, /<a href="\/privacidad"/);
  const onlyTerms = notice("/terminos", null);
  assert.match(onlyTerms, /Términos/);
  assert.match(onlyTerms, /Falta publicar: Política de privacidad/);
  assert.equal(onlyTerms.includes('href="/privacidad"'), false);
  const onlyPrivacy = notice(null, "/privacidad");
  assert.match(onlyPrivacy, /Privacidad/);
  assert.match(onlyPrivacy, /Falta publicar: Términos y condiciones/);
  assert.equal(onlyPrivacy.includes('href="/terminos"'), false);
  const pending = notice(null, null);
  assert.match(pending, /Términos y condiciones/);
  assert.match(pending, /Política de privacidad/);
  assert.match(pending, /en revisión/);
  assert.equal(pending.includes('href="#"'), false);
  const pendingHash = notice("#", "#");
  assert.match(pendingHash, /en revisión/);
  assert.equal(pendingHash.includes('href="#"'), false);

  const readCurrency = readFileSync(resolve(process.cwd(), "src/lib/currency/read-currency.ts"), "utf8");
  const priceResolver = readFileSync(
    resolve(process.cwd(), "src/features/product-detail/lib/price-resolver.ts"),
    "utf8",
  );
  assert.equal(readCurrency.includes("'use cache'"), false);
  assert.equal(priceResolver.includes("'use cache'"), false);
});

test("T-16 store header/footer exponen ganchos data-chrome para tema-sitio", () => {
  const header = readFileSync(
    resolve(process.cwd(), "src/features/shop-home/components/store-header.tsx"),
    "utf8",
  );
  const footer = readFileSync(
    resolve(process.cwd(), "src/features/shop-home/components/store-footer.tsx"),
    "utf8",
  );
  assert.match(header, /<header data-chrome="header"/);
  assert.match(footer, /<footer data-chrome="footer"/);
});

