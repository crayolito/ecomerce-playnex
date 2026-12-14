import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { validateHomeContent } from "../../src/features/shop-home/content/validate";
import {
  publishHomeInputSchema,
  restoreHomeVersionInputSchema,
  saveHomeDraftInputSchema,
  searchHomeProductsInputSchema,
} from "../../src/features/admin/data/home-schemas";

const ADMIN_HOME_FILES = readdirSync("src/features/admin/components")
  .filter((file) => file.startsWith("admin-home-") && file.endsWith(".tsx"))
  .map((file) => `src/features/admin/components/${file}`);

function readAll(paths: readonly string[]): string {
  return paths.map((path) => readFileSync(path, "utf8")).join("\n");
}

test("T-23/T-26 UI admin home: sin inputs de precio/moneda, a11y, conflicto e historial", () => {
  assert.ok(ADMIN_HOME_FILES.length >= 7);
  const source = readAll(ADMIN_HOME_FILES);
  assert.equal(/dangerouslySetInnerHTML/.test(source), false);
  assert.match(source, /Precio actual \(solo lectura\)/);
  assert.match(source, /Precio de catálogo en solo lectura, no editable/);
  assert.equal(/name=["'](?:price|precio|currency|moneda)["']/.test(source), false);
  assert.equal(/type="number"[^>]*(?:price|precio|currency|moneda)/i.test(source), false);
  assert.match(source, /\/admin\/configuracion/);
  assert.match(source, /WhatsApp de soporte \(solo lectura\)/);
  assert.match(source, /El borrador cambió en otra sesión/);
  assert.match(source, /Recargar versión/);
  assert.match(source, /aria-live="polite"/);
  assert.match(source, /role="alert"/);
  assert.match(source, /aria-label=\{`Subir /);
  assert.match(source, /aria-label=\{`Bajar /);
  assert.match(source, /\/admin\/home\/preview/);
  assert.match(source, /Vista previa — no publicado/);
  assert.match(source, /inert/);
  assert.match(source, /Subida deshabilitada/);
  assert.equal(/Confirmar restaurar v/.test(source), true);
  assert.equal(/Borrar versión|Eliminar versión/.test(source), false);
  assert.equal(/:\s*any\b/.test(source), false);
});

test("T-26/T-27 estática: delegación, sin secretos ni sanitizer propio, limpieza de mocks", () => {
  const homeImage = readFileSync("src/features/admin/data/home-image.ts", "utf8");
  assert.match(homeImage, /signCloudinaryUpload/);
  assert.equal(/createHmac|CLOUDINARY_API_SECRET|api_secret/.test(homeImage), false);

  const shopFooter = readFileSync("src/features/shop-home/components/store-footer.tsx", "utf8");
  assert.ok(shopFooter.includes("getShopLegalLinks") || shopFooter.includes("StoreFooterView"));
  const legal = readFileSync("src/features/shop-home/data/legal.ts", "utf8");
  assert.match(legal, /getPublishedLegalLinks/);
  assert.match(legal, /from "\.\.\/\.\.\/content-pages\/data\/legal-links"/);

  const homePaths = [
    ...ADMIN_HOME_FILES,
    "src/features/shop-home/components/store-header.tsx",
    "src/features/shop-home/components/store-footer.tsx",
    "src/features/shop-home/components/home-view.tsx",
    "src/features/shop-home/data/chrome.ts",
    "src/features/shop-home/data/home-view.ts",
  ];
  const source = readAll(homePaths);
  assert.equal(/dangerouslySetInnerHTML/.test(source), false);
  assert.equal(/TU_NUMERO|WHATSAPP_PHONE_NUMBER|buildWhatsAppHref|WHATSAPP_PREFILL_MESSAGE/.test(source), false);
  assert.equal(/shopHomeMocks/.test(readFileSync("src/features/shop-home/components/store-header.tsx", "utf8")), false);
  assert.equal(/shopHomeMocks/.test(readFileSync("src/features/shop-home/components/store-footer.tsx", "utf8")), false);
  assert.equal(/CLOUDINARY_API_SECRET|api_secret/.test(source), false);
  assert.equal(/\.fetch\(/.test(source.replace(/home-image-field\.tsx/g, "")), false);

  const previewRoute = readFileSync("src/app/(admin)/admin/home/preview/route.ts", "utf8");
  assert.match(previewRoute, /respondHomePreview/);
  const previewPage = readFileSync("src/app/(preview)/admin-preview/home/page.tsx", "utf8");
  assert.match(previewPage, /robots:\s*\{\s*index:\s*false,\s*follow:\s*false\s*\}/);
  assert.match(previewPage, /dynamic = "force-dynamic"/);
  assert.match(previewPage, /getSession/);
  const previewRouteHelper = readFileSync("src/features/admin/data/home-preview-route.ts", "utf8");
  assert.match(previewRouteHelper, /Cache-Control": "no-store"/);
  assert.match(previewRouteHelper, /X-Robots-Tag": "noindex, nofollow"/);
  assert.match(previewRouteHelper, /Referrer-Policy": "no-referrer"/);
});

test("T-26 XSS: URLs peligrosas rechazadas y sin HTML crudo en content", () => {
  const base = {
    schemaVersion: 1,
    sections: [
      {
        type: "hero",
        visible: true,
        autoplay: false,
        slides: [
          {
            id: "slide-0001",
            image: { kind: "asset", path: "/placeholders/slide-gift.svg" },
            alt: "Slide",
            destination: { type: "url", url: "javascript:alert(1)" },
            durationMs: 4000,
            active: true,
          },
        ],
      },
    ],
    chrome: {
      header: {
        logo: null,
        logoAlt: "PlayNexStore",
        menu: [],
        promo: null,
        categories: { visible: false, items: [] },
      },
      footer: {
        description: "Descripción",
        groups: [],
        socials: [{ network: "instagram", label: "IG", url: "data:text/html,<script>" }],
        copyrightText: "© {year}",
      },
    },
  };
  const result = validateHomeContent(base);
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.ok(result.errors.some((error) => error.path.includes("destination")));
    assert.ok(result.errors.some((error) => error.path.includes("socials")));
  }
});


test("T-26/T-27 IDOR/BOLA: inputs estrictos rechazan pageId y campos extra", () => {
  assert.equal(saveHomeDraftInputSchema.safeParse({ content: {}, revision: 1, pageId: "otra" }).success, false);
  assert.equal(publishHomeInputSchema.safeParse({ revision: 1, pageId: "otra" }).success, false);
  assert.equal(restoreHomeVersionInputSchema.safeParse({ version: 1, revision: 1, slug: "home" }).success, false);
  assert.equal(searchHomeProductsInputSchema.safeParse({ q: "gift", limit: 10, pageId: "x" }).success, false);
});
