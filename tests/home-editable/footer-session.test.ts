import assert from "node:assert/strict";
import { test } from "node:test";
import { PAGE_FIXED_MAP } from "../../data/home-editable.ts";
import type { Destination } from "../../data/home-editable.types.ts";
import { resolveShopChromeData } from "../../src/features/shop-home/data/chrome-view.ts";
import type { ResolvedDestination } from "../../src/features/shop-home/data/destinations.ts";
import type { ShopLegalLinksState } from "../../src/features/shop-home/data/legal.ts";
import type { Queryable } from "../../src/lib/db/queryable.ts";
import { loadComponent, renderToHtml, React } from "./render-helper.mjs";

const { StoreFooterView } = loadComponent(
  "src/features/shop-home/components/store-footer.tsx",
);

const legal: ShopLegalLinksState = { links: [], missing: [], warning: null };

const resolveFixedPages = async (
  inputs: readonly Destination[],
): Promise<ResolvedDestination[]> =>
  inputs.map((input): ResolvedDestination => {
    if (input.type !== "page") return { type: "none", href: null };
    const href = PAGE_FIXED_MAP[input.page];
    return href ? { type: "page", href } : { type: "none", href: null };
  });

async function resolveFooterGroups(hasSession: boolean) {
  const db = {
    query: async () => {
      throw new Error("no debería consultar con default");
    },
  } as unknown as Queryable;
  const chrome = await resolveShopChromeData({
    db,
    content: null,
    hasSession,
    currencyState: { adminDefault: "BOB", sellable: ["BOB"], effective: "BOB" },
    supportWhatsapp: null,
    legal,
    walletBalanceUsd: null,
    resolveDestinations: resolveFixedPages,
  });
  const { groups, ...footer } = chrome.footer;
  const html = renderToHtml(
    React.createElement(StoreFooterView, {
      logo: footer.logo,
      description: footer.description,
      groups,
      socials: footer.socials,
      copyright: footer.copyright,
      supportWhatsapp: chrome.supportWhatsapp,
      legalLinks: chrome.legalLinks,
      paymentMethods: footer.paymentMethods,
      currentYear: chrome.currentYear,
    }),
  );
  return { chrome, html, hrefs: groups.flatMap((g) => g.links.map((l) => l.href)) };
}

test("S3: footer con sesión oculta «Iniciar sesión» y conserva «Mi cuenta»", async () => {
  const authed = await resolveFooterGroups(true);
  assert.equal(authed.chrome.header.hasSession, true);
  assert.equal(authed.hrefs.includes("/login"), false);
  assert.equal(authed.hrefs.includes("/cuenta"), true);
  assert.equal(authed.html.includes("Iniciar sesión"), false);
  assert.equal(authed.html.includes('href="/login"'), false);
  assert.match(authed.html, /href="\/cuenta"[^>]*>Mi cuenta</);
  assert.match(authed.html, /href="\/catalogo"/);
});

test("S3: footer sin sesión mantiene «Iniciar sesión» y el resto", async () => {
  const anon = await resolveFooterGroups(false);
  assert.equal(anon.chrome.header.hasSession, false);
  assert.equal(anon.hrefs.includes("/login"), true);
  assert.equal(anon.hrefs.includes("/cuenta"), true);
  assert.match(anon.html, /href="\/login"[^>]*>Iniciar sesión</);
  assert.match(anon.html, /href="\/cuenta"[^>]*>Mi cuenta</);
  assert.match(anon.html, /href="\/catalogo"/);
});

test("S3: footer con sesión oculta «Iniciar sesión» aunque el contenido publicado no tenga destino", async () => {
  const { DEFAULT_HOME_CONTENT } = await import("../../data/home-editable.ts");
  const content = structuredClone(DEFAULT_HOME_CONTENT);
  for (const group of content.chrome.footer.groups) {
    for (const link of group.links) {
      if (link.label === "Iniciar sesión") link.destination = { type: "none" };
    }
  }
  const chrome = await resolveShopChromeData({
    db: { query: async () => { throw new Error("no consulta"); } } as unknown as Queryable,
    content,
    hasSession: true,
    currencyState: { adminDefault: "BOB", sellable: ["BOB"], effective: "BOB" },
    supportWhatsapp: null,
    legal,
    walletBalanceUsd: null,
    resolveDestinations: resolveFixedPages,
  });
  const labels = chrome.footer.groups.flatMap((g) => g.links.map((l) => l.label));
  assert.equal(labels.includes("Iniciar sesión"), false);
  assert.equal(labels.includes("Mi cuenta"), true);
});
