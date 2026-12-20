import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import { loadComponent, renderToHtml, React } from "./render-helper.mjs";
import { getShopLegalLinks } from "../../src/features/shop-home/data/legal";

const { StoreFooterView } = loadComponent(
  "src/features/shop-home/components/store-footer.tsx",
);

function renderFooter(overrides: Record<string, unknown> = {}): string {
  return renderToHtml(
    React.createElement(StoreFooterView, {
      logo: {
        src: "/brand/logo.jpeg",
        width: 1254,
        height: 1254,
        alt: "PlayNexStore",
      },
      description: "Tienda digital de PlayNexStore.",
      groups: [
        {
          title: "Tienda",
          links: [
            { label: "Catálogo", href: "/catalogo" },
            { label: "Soporte", href: null },
            { label: "Externo", href: "https://example.com/x", external: true },
            { label: "Malicioso", href: "javascript:alert(1)" },
          ],
        },
        { title: "Vacía", links: [] },
      ],
      socials: [
        { network: "instagram", label: "Instagram", url: "https://instagram.com/playnex" },
        { network: "x", label: "X", url: null },
      ],
      copyright: "© {year} PlayNexStore. Todos los derechos reservados.",
      supportWhatsapp: "+591 70000000",
      legalLinks: [],
      currentYear: 2030,
      ...overrides,
    }),
  );
}

test("T-15 footer: grupos/links resueltos, none como texto, externo rel y grupo vacío omitido", () => {
  const html = renderFooter();
  assert.match(html, /href="\/catalogo"/);
  assert.match(html, /<span[^>]*>Soporte<\/span>/);
  assert.equal(/<a[^>]*>\s*Soporte/.test(html), false, "none no es ancla");
  assert.match(
    html,
    /href="https:\/\/example\.com\/x"[^>]*rel="noopener noreferrer"/,
  );
  assert.equal(html.includes("javascript:"), false);
  assert.equal(html.includes("Vacía"), false, "grupo sin links omitido");
  assert.equal(html.includes('href="#"'), false);
  assert.match(html, /src="\/brand\/logo\.jpeg"[^>]*data-testid="footer-logo"/);
  assert.match(html, /min-w-0/);
  assert.match(html, /break-words/);
  assert.match(html, /grid-cols-1/);
});

test("T-15 footer: sociales (null sin anchor, externo con rel) y WhatsApp E.164/null", () => {
  const html = renderFooter();
  assert.match(
    html,
    /href="https:\/\/instagram\.com\/playnex"[^>]*aria-label="Instagram de PlayNexStore"[^>]*rel="noopener noreferrer"/,
  );
  const xStart = html.indexOf("X de PlayNexStore");
  assert.ok(xStart > 0);
  const xSlice = html.slice(xStart - 220, xStart + 40);
  assert.equal(xSlice.includes("<a "), false, "red sin URL no es ancla");
  assert.match(xSlice, /role="img"/);

  assert.match(
    html,
    /href="https:\/\/wa\.me\/59170000000"[^>]*data-testid="footer-whatsapp"/,
  );
  const noWa = renderFooter({ supportWhatsapp: null });
  assert.equal(noWa.includes("footer-whatsapp"), false);
  assert.equal(noWa.includes("wa.me"), false);
  const direct = renderFooter({ supportWhatsapp: "https://wa.me/59171111111" });
  assert.match(direct, /href="https:\/\/wa\.me\/59171111111"/);

  const allNetworks = renderFooter({
    socials: [
      { network: "instagram", label: "Instagram", url: null },
      { network: "x", label: "X", url: null },
      { network: "youtube", label: "YouTube", url: null },
      { network: "facebook", label: "Facebook", url: null },
      { network: "tiktok", label: "TikTok", url: null },
    ],
  });
  for (const label of ["Instagram", "X", "YouTube", "Facebook", "TikTok"]) {
    assert.match(allNetworks, new RegExp(`aria-label="${label} de PlayNexStore"`));
  }
  assert.equal(allNetworks.includes("<a href=\"https://instagram"), false);
});

test("T-15 footer: legales 2/1/0 publicados, dedupe con content y {year} reemplazado", () => {
  const legal = [
    { slug: "terminos", label: "Términos", href: "/terminos" },
    { slug: "privacidad", label: "Privacidad", href: "/privacidad" },
  ];
  const two = renderFooter({ legalLinks: legal });
  assert.match(two, /aria-label="Legal"/);
  assert.match(two, /href="\/terminos"/);
  assert.match(two, /href="\/privacidad"/);

  const one = renderFooter({ legalLinks: [legal[0]] });
  assert.match(one, /aria-label="Legal"/);
  assert.match(one, /href="\/terminos"/);
  assert.equal(one.includes("/privacidad"), false);

  const zero = renderFooter({ legalLinks: [] });
  assert.match(zero, /aria-label="Legal"/);
  assert.match(zero, /Términos y Privacidad en revisión/);
  assert.equal(zero.includes("/terminos"), false);
  assert.equal(zero.includes("/privacidad"), false);

  const deduped = renderFooter({
    groups: [
      {
        title: "Legal",
        links: [{ label: "Términos", href: "/terminos" }],
      },
    ],
    legalLinks: legal,
  });
  assert.equal((deduped.match(/aria-label="Legal"/g) ?? []).length, 1);
  assert.equal((deduped.match(/>Términos</g) ?? []).length, 1);
  assert.equal((deduped.match(/>Privacidad</g) ?? []).length, 1);

  const withYear = renderFooter({ copyright: "© {year} PlayNexStore", currentYear: 2031 });
  assert.match(withYear, /© 2031 PlayNexStore/);
  assert.equal(withYear.includes("{year}"), false);
});

test("T-15 footer consume helper legal y falla degradado sin romper", async () => {
  const source = readFileSync(
    resolve(process.cwd(), "src/features/shop-home/components/store-footer.tsx"),
    "utf8",
  );
  assert.match(source, /import \{ getShopLegalLinks \} from "\.\.\/data\/legal"/);
  assert.match(source, /await getShopLegalLinks\(\)/);
  assert.equal(source.includes("dangerouslySetInnerHTML"), false);
  assert.equal(source.includes("SanitizedHtml"), false);
  assert.equal(source.includes("TU_NUMERO"), false);
  assert.equal(source.includes("data/shop-home"), false);

  const events: Array<{ event: string; level: string }> = [];
  const logger = ((level: string, event: string) => {
    events.push({ level, event });
  }) as unknown as typeof import("../../src/lib/log/app-log").logEvent;

  const two = await getShopLegalLinks({
    getLinks: async () => [
      { slug: "terminos", label: "Términos", href: "/terminos" },
      { slug: "privacidad", label: "Privacidad", href: "/privacidad" },
    ],
    logger,
  });
  assert.equal(two.links.length, 2);
  assert.equal(two.missing.length, 0);
  assert.equal(two.warning, null);

  const one = await getShopLegalLinks({
    getLinks: async () => [
      { slug: "terminos", label: "Términos", href: "/terminos" },
    ],
    logger,
  });
  assert.equal(one.links.length, 1);
  assert.deepEqual(one.missing, ["privacidad"]);
  assert.match(one.warning ?? "", /Privacidad/);

  const zero = await getShopLegalLinks({
    getLinks: async () => {
      throw new Error("db caída");
    },
    logger,
  });
  assert.equal(zero.links.length, 0);
  assert.deepEqual(zero.missing, ["terminos", "privacidad"]);
  assert.ok(events.some((entry) => entry.event === "home.legal_links.error"));
  assert.ok(events.some((entry) => entry.event === "home.legal_links.missing"));
  assert.ok(events.every((entry) => entry.level !== "log"));
});
