import assert from "node:assert/strict";
import { test } from "node:test";
import type { Destination } from "../../data/home-editable.types";
import {
  resolveDestinationsBatch,
  queryPublishedPageSlugs,
} from "../../src/features/shop-home/data/destinations";
import { getShopSupportWhatsapp, whatsappHrefFromSetting } from "../../src/lib/support/contact";
import { getShopLegalLinks, evaluateLegalLinks } from "../../src/features/shop-home/data/legal";
import type { PublishedLegalLink } from "../../src/features/content-pages/data/legal-links";

const P_OK = "11111111-1111-4111-8111-111111111111";
const P_HIDDEN = "22222222-2222-4222-8222-222222222222";
const P_DELETED = "33333333-3333-4333-8333-333333333333";
const P_SOLDOUT = "44444444-4444-4444-8444-444444444444";
const C_OK = "55555555-5555-4555-8555-555555555555";
const C_HIDDEN = "66666666-6666-4666-8666-666666666666";
const C_DELETED = "77777777-7777-4777-8777-777777777777";

function fakeDestinationDb() {
  const calls: string[] = [];
  const db = {
    query: async (sql: string, params?: unknown[]) => {
      if (sql.includes("FROM products p")) {
        calls.push("products");
        const ids = (params?.[0] ?? []) as string[];
        const rows = [];
        for (const id of ids) {
          if (id === P_OK) {
            rows.push({ id, slug: "gift-card", visible: true, has_available: true });
          } else if (id === P_DELETED) {
            rows.push({ id, slug: "borrado", visible: false, has_available: false });
          } else if (id === P_SOLDOUT) {
            rows.push({ id, slug: "agotado", visible: true, has_available: false });
          }
          // P_HIDDEN no aparece (oculto / sin variantes habilitadas)
        }
        return { rows };
      }
      if (sql.includes("FROM categories")) {
        calls.push("categories");
        const ids = (params?.[0] ?? []) as string[];
        const rows = ids
          .filter((id) => id === C_OK)
          .map((id) => ({ id, slug: "gift-cards" }));
        return { rows };
      }
      if (sql.includes("FROM content_pages")) {
        calls.push("content_pages");
        const slugs = (params?.[0] ?? []) as string[];
        return { rows: slugs.filter((slug) => slug === "pagina-publicada").map((slug) => ({ slug })) };
      }
      throw new Error(`query inesperada: ${sql.slice(0, 40)}`);
    },
  };
  return { db: db as unknown as import("../../src/lib/db/queryable").Queryable, calls };
}

test("T-06 destinos: producto visible/agotado/borrado/oculto/inexistente; categoría; page; url; none", async () => {
  const { db, calls } = fakeDestinationDb();
  const inputs: Destination[] = [
    { type: "product", productId: P_OK },
    { type: "product", productId: P_OK },
    { type: "product", productId: P_SOLDOUT },
    { type: "product", productId: P_HIDDEN },
    { type: "product", productId: P_DELETED },
    { type: "product", productId: "88888888-8888-4888-8888-888888888888" },
    { type: "product", productId: "no-uuid" },
    { type: "category", categoryId: C_OK },
    { type: "category", categoryId: C_HIDDEN },
    { type: "category", categoryId: C_DELETED },
    { type: "category", categoryId: "no-uuid" },
    { type: "page", page: "home" },
    { type: "page", page: "catalogo" },
    { type: "page", page: "pagina-publicada" },
    { type: "page", page: "pagina-borrador" },
    { type: "page", page: "../admin" },
    { type: "url", url: "https://example.com/oferta" },
    { type: "url", url: "http://example.com" },
    { type: "url", url: "javascript:alert(1)" },
    { type: "none" },
  ];
  const results = await resolveDestinationsBatch(db, inputs);
  assert.deepEqual(results.slice(0, 1), [
    {
      type: "product",
      href: "/productos/gift-card",
      productId: P_OK,
      slug: "gift-card",
      visible: true,
      soldOut: false,
    },
  ]);
  assert.equal(results[1].href, "/productos/gift-card");
  assert.equal(results[2].type, "product");
  if (results[2].type === "product") {
    assert.equal(results[2].href, "/productos/agotado");
    assert.equal(results[2].soldOut, true);
    assert.equal(results[2].visible, true);
  }
  for (const i of [3, 4, 5, 6]) assert.equal(results[i].type, "broken");
  assert.equal(results[7].type, "category");
  assert.equal(results[7].href, "/categoria/gift-cards");
  for (const i of [8, 9, 10]) assert.equal(results[i].type, "broken");
  assert.deepEqual(results[11], { type: "page", href: "/" });
  assert.deepEqual(results[12], { type: "page", href: "/catalogo" });
  assert.deepEqual(results[13], { type: "page", href: "/pagina-publicada" });
  assert.equal(results[14].type, "broken");
  assert.equal(results[15].type, "broken");
  assert.deepEqual(results[16], {
    type: "url",
    href: "https://example.com/oferta",
    external: true,
    rel: "noopener noreferrer",
  });
  for (const i of [17, 18]) assert.equal(results[i].type, "broken");
  assert.deepEqual(results[19], { type: "none", href: null });

  // 1 query por tipo, sin N+1 aunque haya múltiples destinos del mismo tipo.
  assert.deepEqual(calls, ["products", "categories", "content_pages"]);
});

test("T-06 destinos: sin destinos no consulta; sin page dinámica no consulta content_pages", async () => {
  const { db, calls } = fakeDestinationDb();
  assert.deepEqual(await resolveDestinationsBatch(db, []), []);
  assert.deepEqual(calls, []);
  await resolveDestinationsBatch(db, [
    { type: "page", page: "catalogo" },
    { type: "none" },
  ]);
  assert.deepEqual(calls, []);
  await resolveDestinationsBatch(db, [{ type: "page", page: "pagina-publicada" }]);
  assert.deepEqual(calls, ["content_pages"]);
});

test("T-06 queryPublishedPageSlugs devuelve solo publicadas", async () => {
  const { db } = fakeDestinationDb();
  assert.deepEqual(await queryPublishedPageSlugs(db, ["pagina-publicada", "otra"]), [
    "pagina-publicada",
  ]);
});

test("T-06 WhatsApp: settings null/valor; fallo de DB → null + log; E.164 a wa.me", async () => {
  assert.equal(whatsappHrefFromSetting(null), null);
  assert.equal(whatsappHrefFromSetting(""), null);
  assert.equal(whatsappHrefFromSetting("+591 700-00000"), "https://wa.me/59170000000");

  const okDb = {
    query: async () => ({ rows: [{ support_whatsapp: "+59170000000" }] }),
  } as unknown as import("../../src/lib/db/queryable").Queryable;
  assert.equal(
    await getShopSupportWhatsapp(okDb),
    "https://wa.me/59170000000",
  );

  const nullDb = {
    query: async () => ({ rows: [{ support_whatsapp: null }] }),
  } as unknown as import("../../src/lib/db/queryable").Queryable;
  assert.equal(await getShopSupportWhatsapp(nullDb), null);

  const calls: Array<{ level: string; event: string; fields: Record<string, unknown> }> = [];
  const logger = ((level: string, event: string, fields = {}) => {
    calls.push({ level, event, fields });
  }) as unknown as typeof import("../../src/lib/log/app-log").logEvent;
  const brokenDb = {
    query: async () => {
      throw new Error("db caida");
    },
  } as unknown as import("../../src/lib/db/queryable").Queryable;
  assert.equal(await getShopSupportWhatsapp(brokenDb, logger), null);
  const logged = calls.find((c) => c.event === "home.support.error");
  assert.ok(logged);
  assert.equal(logged.level, "error");
  assert.ok(typeof logged.fields.correlationId === "string");
});

test("T-06 legal: 2/1/0 publicadas; aviso estructurado; fallo → [] sin romper", async () => {
  const both: PublishedLegalLink[] = [
    { slug: "terminos", label: "Términos", href: "/terminos" },
    { slug: "privacidad", label: "Privacidad", href: "/privacidad" },
  ];
  const full = evaluateLegalLinks(both);
  assert.deepEqual(full.missing, []);
  assert.equal(full.warning, null);

  const calls: Array<{ level: string; event: string; fields: Record<string, unknown> }> = [];
  const logger = ((level: string, event: string, fields = {}) => {
    calls.push({ level, event, fields });
  }) as unknown as typeof import("../../src/lib/log/app-log").logEvent;

  const one = await getShopLegalLinks({
    getLinks: async () => [both[0]],
    logger,
  });
  assert.equal(one.links.length, 1);
  assert.deepEqual(one.missing, ["privacidad"]);
  assert.ok(one.warning && one.warning.includes("Privacidad"));
  const warn = calls.find((c) => c.event === "home.legal_links.missing");
  assert.ok(warn);
  assert.equal(warn.level, "warn");
  assert.equal(warn.fields.missing, "privacidad");
  assert.ok(typeof warn.fields.correlationId === "string");

  const none = await getShopLegalLinks({ getLinks: async () => [], logger });
  assert.deepEqual(none.links, []);
  assert.deepEqual(none.missing, ["terminos", "privacidad"]);
  assert.ok(none.warning);

  calls.length = 0;
  const failed = await getShopLegalLinks({
    getLinks: async () => {
      throw new Error("fallo legal");
    },
    logger,
  });
  assert.deepEqual(failed.links, []);
  assert.deepEqual(failed.missing, ["terminos", "privacidad"]);
  assert.ok(calls.some((c) => c.event === "home.legal_links.error"));
  assert.ok(calls.some((c) => c.event === "home.legal_links.missing"));
});
