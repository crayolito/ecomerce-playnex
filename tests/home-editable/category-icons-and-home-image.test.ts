import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { CATEGORY_ICON_IDS } from "../../data/home-editable";
import {
  HOME_IMAGE_FALLBACK_SRC,
  normalizeExternalImageUrl,
  safeHomeImagePreviewSrc,
} from "../../src/features/admin/lib/home-image-preview";
import {
  categoryIconForSlug,
  categoryIconFromDb,
} from "../../src/features/shop-home/lib/category-icons";
import type { ImageSource } from "../../data/home-editable.types";

test("S7 categoría: íconos válidos desde BD y fallback por slug", () => {
  for (const icon of CATEGORY_ICON_IDS) {
    assert.equal(categoryIconFromDb(icon), icon);
  }
  assert.equal(categoryIconFromDb("no-existe"), null);
  assert.equal(categoryIconFromDb(null), null);
  assert.equal(categoryIconFromDb(123), null);
  assert.equal(categoryIconForSlug("gift-cards", "Gift Cards"), "gift");
  assert.equal(categoryIconForSlug("recargas", "Recargas"), "phone");
  assert.equal(categoryIconForSlug("musica", "Música"), "music");
  assert.equal(categoryIconForSlug("raro", "Raro"), "gift");
});

test("S7 home operativo lee categories.icon de la BD con fallback", () => {
  const source = readFileSync("src/features/shop-home/data/home-operational.ts", "utf8");
  assert.match(source, /c\.icon/);
  assert.match(source, /categoryIconFromDb\(row\.icon\)/);
});

test("S7 admin: selector de ícono buscable y obligatorio", () => {
  const picker = readFileSync("src/features/admin/components/admin-category-icon-picker.tsx", "utf8");
  assert.match(picker, /CATEGORY_ICON_IDS/);
  assert.match(picker, /role="radiogroup"/);
  assert.match(picker, /type="search"/);
  assert.match(picker, /aria-required="true"/);
  assert.match(picker, /category-icon-option-/);

  const view = readFileSync("src/features/admin/components/admin-categories-view.tsx", "utf8");
  assert.match(view, /AdminCategoryIconPicker/);
  assert.match(view, /Elegí un ícono para la categoría/);
  assert.match(view, /icon: draft\.icon/);
});

test("S6 editor Home: solo Cloudinary y URL, preview segura con fallback", () => {
  const source = readFileSync("src/features/admin/components/admin-home-image-field.tsx", "utf8");
  assert.match(source, /Subir archivo/);
  assert.match(source, /Pegar URL/);
  assert.equal(/Asset local permitido|ASSET_OPTIONS/.test(source), false);
  assert.equal(/from "next\/image"/.test(source), false);
  assert.match(source, /<img/);
  assert.match(source, /data-fallback/);
  assert.match(source, /role="alert"/);
});

test("S6 preview: valida seguros y nunca devuelve una URL peligrosa", () => {
  assert.equal(
    safeHomeImagePreviewSrc({ kind: "asset", path: "/placeholders/slide-gift.svg" }, null),
    "/placeholders/slide-gift.svg",
  );
  assert.equal(
    safeHomeImagePreviewSrc(
      { kind: "external", url: "https://images.unsplash.com/photo-1?w=800", width: 800, height: 600 },
      null,
    ),
    "https://images.unsplash.com/photo-1?w=800",
  );
  const badExternal: ImageSource[] = [
    { kind: "external", url: "https://", width: 1, height: 1 },
    { kind: "external", url: "https://example.com/a b.jpg", width: 1, height: 1 },
    { kind: "external", url: "http://example.com/a.jpg", width: 1, height: 1 },
    { kind: "external", url: " javascript:alert(1)", width: 1, height: 1 },
    { kind: "asset", path: "relative/path.png" },
  ];
  for (const bad of badExternal) {
    assert.equal(safeHomeImagePreviewSrc(bad, "demo"), null, JSON.stringify(bad));
  }
  const cloud: ImageSource = {
    kind: "cloudinary",
    publicId: "playnexstore/home/slide",
    version: 12,
    format: "webp",
    width: 1200,
    height: 600,
  };
  assert.equal(
    safeHomeImagePreviewSrc(cloud, "demo"),
    "https://res.cloudinary.com/demo/image/upload/v12/playnexstore/home/slide.webp",
  );
  assert.equal(safeHomeImagePreviewSrc(cloud, null), null);
  assert.equal(safeHomeImagePreviewSrc({ ...cloud, publicId: "../escape" }, "demo"), null);
  assert.equal(HOME_IMAGE_FALLBACK_SRC, "/placeholders/slide-gift.svg");
});

test("S6 URL externa: se recorta y rechaza espacios/controles", () => {
  assert.equal(
    normalizeExternalImageUrl("  https://cdn.example.com/foto.png  "),
    "https://cdn.example.com/foto.png",
  );
  assert.equal(normalizeExternalImageUrl("https://cdn.example.com/foto.png "), "https://cdn.example.com/foto.png");
  assert.equal(normalizeExternalImageUrl("https://cdn.example.com/fo to.png"), null);
  assert.equal(normalizeExternalImageUrl("https://"), null);
  assert.equal(normalizeExternalImageUrl("javascript:alert(1)"), null);
});
