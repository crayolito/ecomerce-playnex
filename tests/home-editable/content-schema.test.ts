import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DEFAULT_HOME_CONTENT,
  HOME_LIMITS,
} from "../../data/home-editable";
import type { HomeContent } from "../../data/home-editable.types";
import {
  canonicalizeHomeContent,
  contentHash,
} from "../../src/features/shop-home/content/canonical";
import {
  isSafeHttpsUrl,
  isSafePublicId,
} from "../../src/features/shop-home/content/schema";
import {
  precheckForbiddenKeys,
  validateHomeContent,
} from "../../src/features/shop-home/content/validate";

const UUID_A = "11111111-1111-4111-8111-111111111111";
const UUID_B = "22222222-2222-4222-8222-222222222222";

function cloneDefault(): HomeContent {
  return structuredClone(DEFAULT_HOME_CONTENT);
}

function assertInvalid(raw: unknown, expectedPathPart?: string): void {
  const result = validateHomeContent(raw);
  assert.equal(result.ok, false);
  if (result.ok) return;
  assert.ok(result.errors.length > 0);
  if (expectedPathPart) {
    assert.ok(
      result.errors.some((error) => error.path.includes(expectedPathPart)),
      `se esperaba error en ${expectedPathPart}; recibido: ${JSON.stringify(result.errors)}`,
    );
  }
}

test("T-03 default válido y round-trip estable", () => {
  const result = validateHomeContent(DEFAULT_HOME_CONTENT);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(result.value, DEFAULT_HOME_CONTENT);
  assert.deepEqual(validateHomeContent(result.value), {
    ok: true,
    value: DEFAULT_HOME_CONTENT,
  });
});

test("T-03 secciones siempre en orden fijo (hero primero) aunque el JSON venga movido", () => {
  const moved = cloneDefault();
  moved.sections = [
    moved.sections[2]!,
    moved.sections[0]!,
    moved.sections[3]!,
    moved.sections[1]!,
  ];
  const result = validateHomeContent(moved);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(
    result.value.sections.map((section) => section.type),
    ["hero", "promotions", "why_us", "payments"],
  );
});

test("T-03 utilityBar ausente → default apagado (compat versiones viejas)", () => {
  const legacy = cloneDefault() as unknown as Record<string, unknown>;
  const chrome = legacy.chrome as { header: Record<string, unknown> };
  delete chrome.header.utilityBar;
  const result = validateHomeContent(legacy);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(result.value.chrome.header.utilityBar, {
    enabled: false,
    messages: [],
  });
});

test("T-03 utilityBar enabled+messages válidos; tope y vacíos se rechazan", () => {
  const ok = cloneDefault();
  ok.chrome.header.utilityBar = {
    enabled: true,
    messages: ["Entrega instantánea 24/7", "Pago seguro"],
  };
  assert.equal(validateHomeContent(ok).ok, true);

  const tooMany = cloneDefault();
  tooMany.chrome.header.utilityBar = {
    enabled: true,
    messages: Array.from({ length: HOME_LIMITS.maxUtilityMessages + 1 }, (_, i) => `Msg ${i + 1}`),
  };
  assertInvalid(tooMany, "utilityBar");

  const blank = cloneDefault();
  blank.chrome.header.utilityBar = {
    enabled: true,
    messages: ["   "],
  };
  assertInvalid(blank, "utilityBar");
});

test("T-03 schemaVersion distinto de 1 falla con mensaje claro", () => {
  const content = { ...cloneDefault(), schemaVersion: 2 };
  const result = validateHomeContent(content);
  assert.equal(result.ok, false);
  if (result.ok) return;
  assert.ok(
    result.errors.some((error) =>
      /schemaVersion no soportado/.test(error.message),
    ),
    JSON.stringify(result.errors),
  );
});

test("T-03 claves extra en cualquier nivel se rechazan", () => {
  const root = { ...cloneDefault(), extra: 1 };
  assertInvalid(root);
  const content = cloneDefault();
  (content.chrome.header as unknown as Record<string, unknown>).extra = true;
  assertInvalid(content);
  const promo = content.sections.find((s) => s.type === "promotions");
  assert.ok(promo && promo.type === "promotions");
  promo.items.push({
    id: "promo-item-1",
    productId: UUID_A,
    ribbon: null,
    extra: "no",
  } as unknown as (typeof promo.items)[number]);
  assertInvalid(content, "items[0]");
});

test("T-03 ids inválidos, UUID inválido, page fuera de contrato", () => {
  const content = cloneDefault();
  const hero = content.sections.find((s) => s.type === "hero");
  assert.ok(hero && hero.type === "hero");
  hero.slides[0].id = "corto";
  assertInvalid(content, "slides[0].id");

  const content2 = cloneDefault();
  const hero2 = content2.sections.find((s) => s.type === "hero");
  assert.ok(hero2 && hero2.type === "hero");
  hero2.slides[0].destination = { type: "product", productId: "no-uuid" };
  assertInvalid(content2, "slides[0].destination.productId");

  const content3 = cloneDefault();
  const menu = content3.chrome.header.menu;
  menu[0].destination = { type: "page", page: "../admin" };
  assertInvalid(content3, "menu[0].destination.page");

  const content4 = cloneDefault();
  content4.chrome.header.menu[0].destination = {
    type: "page",
    page: "legal-valido",
  };
  assert.equal(validateHomeContent(content4).ok, true);
});

test("T-03 URLs maliciosas y publicId inseguro", () => {
  const badUrls = [
    "#",
    "http://example.com",
    "//example.com",
    "javascript:alert(1)",
    "data:text/html,x",
    "https://user:pass@example.com",
    "https://example.com/#frag",
    "https://example.com/a b",
    "",
  ];
  for (const url of badUrls) {
    assert.equal(isSafeHttpsUrl(url), false, url);
    const content = cloneDefault();
    content.chrome.header.menu[0].destination = { type: "url", url };
    assertInvalid(content, "menu[0].destination.url");
  }
  assert.equal(isSafeHttpsUrl("https://example.com/path?x=1"), true);
  assert.equal(isSafePublicId("playnexstore/home/abc_123"), true);
  assert.equal(isSafePublicId("../secret"), false);
  assert.equal(isSafePublicId("a//b"), false);
  assert.equal(isSafePublicId("/leading"), false);

  const content = cloneDefault();
  content.chrome.header.menu[0].destination = {
    type: "url",
    url: "https://example.com/ok",
  };
  assert.equal(validateHomeContent(content).ok, true);
});

test("T-03 claves de precio en raíz, hoja y array se rechazan con path", () => {
  const root = { ...cloneDefault(), price: "10" };
  const r1 = validateHomeContent(root);
  assert.equal(r1.ok, false);
  if (!r1.ok) assert.equal(r1.errors[0].path, "price");

  const content = cloneDefault();
  (content.chrome.footer as unknown as Record<string, unknown>).currency = "USD";
  const r2 = validateHomeContent(content);
  assert.equal(r2.ok, false);
  if (!r2.ok) assert.ok(r2.errors.some((e) => e.path === "chrome.footer.currency"));

  const content3 = cloneDefault();
  (content3.sections[0] as unknown as Record<string, unknown>).precio = 5;
  const r3 = validateHomeContent(content3);
  assert.equal(r3.ok, false);
  if (!r3.ok) assert.ok(r3.errors.some((e) => e.path === "sections[0].precio"));

  const content4 = cloneDefault();
  content4.chrome.header.menu.push({
    id: "menu-0001",
    label: "X",
    destination: { type: "url", url: "https://example.com" },
  });
  (content4.chrome.header.menu[2] as unknown as Record<string, unknown>).monto = 1;
  const r4 = validateHomeContent(content4);
  assert.equal(r4.ok, false);
  if (!r4.ok) assert.ok(r4.errors.some((e) => e.path === "chrome.header.menu[2].monto"));

  assert.ok(precheckForbiddenKeys({ a: [{ discount: 1 }] }).length > 0);
});

test("T-03 límites exactos (0/máx/exceso)", () => {
  // Slides: 8 válidos, 9 inválidos; duración 2000/15000 ok, fuera falla.
  const withSlides = (count: number) => {
    const content = cloneDefault();
    const hero = content.sections.find((s) => s.type === "hero");
    assert.ok(hero && hero.type === "hero");
    hero.slides = Array.from({ length: count }, (_, i) => ({
      id: `slide-000${i}`,
      image: { kind: "asset", path: "/placeholders/slide-gift.svg" },
      alt: `Slide ${i}`,
      destination: { type: "none" },
      durationMs: 2000,
      active: true,
    }));
    return content;
  };
  assert.equal(validateHomeContent(withSlides(0)).ok, true);
  assert.equal(validateHomeContent(withSlides(HOME_LIMITS.maxSlides)).ok, true);
  assertInvalid(withSlides(HOME_LIMITS.maxSlides + 1), "slides");

  const duration = withSlides(1);
  const hero = duration.sections.find((s) => s.type === "hero");
  assert.ok(hero && hero.type === "hero");
  hero.slides[0].durationMs = 15000;
  assert.equal(validateHomeContent(duration).ok, true);
  hero.slides[0].durationMs = 1999;
  assertInvalid(duration, "durationMs");
  hero.slides[0].durationMs = 15001;
  assertInvalid(duration, "durationMs");

  // Menú: 6 ok, 7 falla.
  const menu = cloneDefault();
  menu.chrome.header.menu = Array.from({ length: 6 }, (_, i) => ({
    id: `menu-item-${i}`,
    label: `Item ${i}`,
    destination: { type: "none" },
  }));
  assert.equal(validateHomeContent(menu).ok, true);
  menu.chrome.header.menu.push({
    id: "menu-item-6",
    label: "Item 6",
    destination: { type: "none" },
  });
  assertInvalid(menu, "menu");

  // Categorías header: 8 ok, 9 falla.
  const cats = cloneDefault();
  cats.chrome.header.categories.items = Array.from({ length: 8 }, (_, i) => ({
    categoryId: i % 2 === 0 ? UUID_A : UUID_B,
    icon: "gift",
    description: `Cat ${i}`,
  }));
  assert.equal(validateHomeContent(cats).ok, true);
  cats.chrome.header.categories.items.push({
    categoryId: UUID_A,
    icon: "gift",
    description: "extra",
  });
  assertInvalid(cats, "categories");

  // Promociones: 12 ok, 13 falla.
  const promos = cloneDefault();
  const promo = promos.sections.find((s) => s.type === "promotions");
  assert.ok(promo && promo.type === "promotions");
  promo.items = Array.from({ length: 12 }, (_, i) => ({
    id: `promo-item-${i}`,
    productId: UUID_A,
    ribbon: null,
  }));
  assert.equal(validateHomeContent(promos).ok, true);
  promo.items.push({ id: "promo-item-12", productId: UUID_A, ribbon: null });
  assertInvalid(promos, "items");

  // Features: visible requiere 1..6.
  const why = cloneDefault();
  const whySection = why.sections.find((s) => s.type === "why_us");
  assert.ok(whySection && whySection.type === "why_us");
  whySection.features = [];
  assertInvalid(whySection && why, "features");
  whySection.visible = false;
  assert.equal(validateHomeContent(why).ok, true);
  whySection.visible = true;
  whySection.features = Array.from({ length: 7 }, (_, i) => ({
    id: `feature-00${i}`,
    icon: "shield",
    title: `F ${i}`,
    description: "d",
  }));
  assertInvalid(why, "features");

  // Footer: 6 grupos ok, 7 falla; 8 links ok, 9 falla; 6 redes ok, 7 falla.
  const footer = cloneDefault();
  footer.chrome.footer.groups = Array.from({ length: 6 }, (_, i) => ({
    title: `Grupo ${i}`,
    links: Array.from({ length: 8 }, (_, j) => ({
      label: `Link ${j}`,
      destination: { type: "none" as const },
    })),
  }));
  footer.chrome.footer.socials = Array.from({ length: 6 }, (_, i) => ({
    network: "instagram" as const,
    label: `Red ${i}`,
    url: null,
  }));
  assert.equal(validateHomeContent(footer).ok, true);
  footer.chrome.footer.groups.push({ title: "Extra", links: [] });
  assertInvalid(footer, "groups");
  footer.chrome.footer.groups.pop();
  footer.chrome.footer.groups[0].links.push({
    label: "Extra",
    destination: { type: "none" },
  });
  assertInvalid(footer, "links");
  footer.chrome.footer.groups[0].links.pop();
  footer.chrome.footer.socials.push({
    network: "x",
    label: "Extra",
    url: null,
  });
  assertInvalid(footer, "socials");

  // Textos vacíos / demasiado largos.
  const labels = cloneDefault();
  labels.chrome.header.menu[0].label = "   ";
  assertInvalid(labels, "label");
  labels.chrome.header.menu[0].label = "x".repeat(61);
  assertInvalid(labels, "label");
});

test("T-03 canonicalización y hash estables", () => {
  const a = cloneDefault();
  const b = cloneDefault();
  // Mismo contenido con distinto orden de keys en un objeto anidado.
  const footerB = b.chrome.footer;
  b.chrome = {
    footer: {
      copyrightText: footerB.copyrightText,
      socials: footerB.socials,
      groups: footerB.groups,
      description: footerB.description,
    },
    header: b.chrome.header,
  };
  assert.equal(canonicalizeHomeContent(a), canonicalizeHomeContent(b));
  assert.equal(contentHash(a), contentHash(b));
  assert.match(contentHash(a), /^[0-9a-f]{64}$/);

  const c = cloneDefault();
  c.chrome.footer.description = `${c.chrome.footer.description} `;
  assert.notEqual(contentHash(a), contentHash(c));
});

test("T-03 JSON > 256 KB se rechaza", () => {
  const content = cloneDefault();
  // Rellenar dentro de límites de texto hasta pasar el límite global de bytes.
  content.chrome.footer.groups = Array.from({ length: 6 }, (_, i) => ({
    title: `Grupo ${i}`,
    links: Array.from({ length: 8 }, (_, j) => ({
      label: `${i}-${j}-${"x".repeat(50)}`,
      destination: { type: "none" as const },
    })),
  }));
  // Un solo objeto no alcanza: forzamos un valor enorme en un campo que el
  // schema rechaza igual; el check de tamaño se prueba con el precheck directo
  // usando un array anidado ficticio y la vía de validación completa.
  const huge = {
    ...cloneDefault(),
    sections: [
      ...DEFAULT_HOME_CONTENT.sections,
      { type: "extra", payload: "x".repeat(HOME_LIMITS.maxContentBytes + 1) },
    ],
  };
  const result = validateHomeContent(huge);
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.ok(
      result.errors.some((error) => /256 KB|262144/.test(error.message)),
      JSON.stringify(result.errors),
    );
  }
});
