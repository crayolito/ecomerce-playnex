import assert from "node:assert/strict";
import { test } from "node:test";
import { shopHomeMocks } from "../../data/shop-home";
import {
  ASSET_ALLOWLIST,
  DEFAULT_HOME_CONTENT,
  HOME_LIMITS,
  HOME_PAGE_SLUG,
  PAGE_FIXED_MAP,
  PAYMENT_METHOD_ITEMS,
  isAllowedAssetPath,
} from "../../data/home-editable";

const FORBIDDEN_KEY_RE =
  /^(price|amount|precio|currency|moneda|importe|monto|cash|cost|discount|descuento)$/i;

function findForbiddenKeys(value: unknown, path = "$"): string[] {
  if (Array.isArray(value)) {
    return value.flatMap((entry, index) =>
      findForbiddenKeys(entry, `${path}[${index}]`),
    );
  }
  if (value !== null && typeof value === "object") {
    const hits: string[] = [];
    for (const [key, child] of Object.entries(value)) {
      const childPath = `${path}.${key}`;
      if (FORBIDDEN_KEY_RE.test(key)) hits.push(childPath);
      hits.push(...findForbiddenKeys(child, childPath));
    }
    return hits;
  }
  return [];
}

test("T-02 default seguro: schemaVersion 1, 4 secciones únicas, sin IDs de catálogo ni importes", () => {
  assert.equal(DEFAULT_HOME_CONTENT.schemaVersion, 1);
  assert.deepEqual(
    DEFAULT_HOME_CONTENT.sections.map((section) => section.type),
    ["hero", "promotions", "why_us", "payments"],
  );
  assert.deepEqual(findForbiddenKeys(DEFAULT_HOME_CONTENT), []);
  assert.equal(DEFAULT_HOME_CONTENT.chrome.header.promo, null);
  assert.deepEqual(DEFAULT_HOME_CONTENT.chrome.header.utilityBar, {
    enabled: false,
    messages: [],
  });
  assert.deepEqual(DEFAULT_HOME_CONTENT.chrome.header.categories.items, []);
  assert.equal(HOME_LIMITS.maxUtilityMessages, 5);
  const promos = DEFAULT_HOME_CONTENT.sections.find(
    (section) => section.type === "promotions",
  );
  assert.ok(promos && promos.type === "promotions");
  assert.deepEqual(promos.items, []);
  const serialized = JSON.stringify(DEFAULT_HOME_CONTENT);
  assert.equal(serialized.includes("currencyLabel"), false);
  assert.equal(serialized.includes('"#'), false);
  assert.equal(serialized.includes("shopHomeMocks"), false);
});

test("T-02 constantes del contrato", () => {
  assert.equal(HOME_PAGE_SLUG, "home");
  assert.deepEqual(PAGE_FIXED_MAP, {
    home: "/",
    catalogo: "/catalogo",
    soporte: "/soporte",
    carrito: "/carrito",
    login: "/login",
    cuenta: "/cuenta",
  });
  assert.deepEqual(ASSET_ALLOWLIST, ["/brand/logo.jpeg", "/placeholders/*.svg"]);
  assert.equal(isAllowedAssetPath("/brand/logo.jpeg"), true);
  assert.equal(isAllowedAssetPath("/placeholders/slide-gift.svg"), true);
  assert.equal(isAllowedAssetPath("/placeholders/../secret.svg"), false);
  assert.equal(isAllowedAssetPath("/brand/otro.jpeg"), false);
  assert.equal(HOME_LIMITS.maxSlides, 8);
  assert.equal(HOME_LIMITS.maxContentBytes, 256 * 1024);
  assert.equal(HOME_LIMITS.minFeatures, 1);
  assert.equal(HOME_LIMITS.maxFeatures, 6);
});

test("T-02 métodos de pago read-only sin precios y mock de productos intacto", () => {
  assert.equal(PAYMENT_METHOD_ITEMS.length, shopHomeMocks.paymentMethods.length);
  assert.deepEqual(findForbiddenKeys(PAYMENT_METHOD_ITEMS), []);
  assert.ok(Object.isFrozen(PAYMENT_METHOD_ITEMS));
  assert.ok(
    shopHomeMocks.products.length >= 24 && shopHomeMocks.products.length <= 30,
  );
});
