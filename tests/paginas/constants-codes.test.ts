import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { CONTENT_CACHE_TTL_SECONDS, CONTENT_PAGES_TAG, contentPageTag } from "../../src/lib/cache/content-tags.ts";
import {
  CLOUDINARY_CONTENT_FORMATS,
  CLOUDINARY_HOME_FORMATS,
  CLOUDINARY_IMAGE_MAX_BYTES,
  LEGAL_LINK_LABELS,
  LEGAL_PAGE_SLUGS,
  MAX_STYLE_LENGTH,
  PAGE_HTML_MAX_BYTES,
  PAGE_SLUG_MAX_LENGTH,
  PAGE_TITLE_MAX_LENGTH,
  PRODUCT_DESCRIPTION_HTML_MAX_BYTES,
  RESERVED_SLUGS,
  SLUG_RE,
  isReservedSlug,
} from "../../src/lib/html/constants.ts";
import {
  CONTENT_HTML_TOO_LARGE,
  ERROR_HTTP_STATUS,
  IMAGE_TOO_LARGE,
  IMAGE_TYPE_NOT_ALLOWED,
  IMAGE_UPLOAD_NOT_CONFIGURED,
  PAGE_CONFLICT,
  PAGE_NOT_FOUND,
  PAGE_NOT_PUBLISHED,
  PAGE_SLUG_IMMUTABLE,
  PAGE_SLUG_RESERVED,
  PAGE_SLUG_TAKEN,
  defaultTitleForCode,
} from "../../src/lib/errors/codes.ts";

const CONSTANTS_SRC = new URL("../../src/lib/html/constants.ts", import.meta.url);
const TAGS_SRC = new URL("../../src/lib/cache/content-tags.ts", import.meta.url);

test("límites y constantes de contenido coinciden con D7/D8/D13", () => {
  assert.equal(PAGE_HTML_MAX_BYTES, 131_072);
  assert.equal(PRODUCT_DESCRIPTION_HTML_MAX_BYTES, 20_480);
  assert.equal(PAGE_TITLE_MAX_LENGTH, 200);
  assert.equal(PAGE_SLUG_MAX_LENGTH, 80);
  assert.equal(MAX_STYLE_LENGTH, 1_000);
  assert.equal(CLOUDINARY_IMAGE_MAX_BYTES, 5_242_880);
  assert.equal(CLOUDINARY_CONTENT_FORMATS, "jpg,jpeg,png,webp,avif");
  assert.equal(CLOUDINARY_HOME_FORMATS, "jpg,jpeg,png,webp");
  assert.deepEqual([...LEGAL_PAGE_SLUGS], ["terminos", "privacidad"]);
  assert.equal(LEGAL_LINK_LABELS.terminos, "Términos");
  assert.equal(LEGAL_LINK_LABELS.privacidad, "Privacidad");
});

test("SLUG_RE acepta minúsculas y rechaza mayúsculas/acentos/espacios", () => {
  for (const ok of ["terminos", "privacidad", "a", "pagina-1", "x-2-y"]) {
    assert.equal(SLUG_RE.test(ok), true, ok);
  }
  for (const bad of ["Terminos", "página", "a_b", "a--b", "-a", "a-", "a b", ""]) {
    assert.equal(SLUG_RE.test(bad), false, bad);
  }
});

test("cada slug de D14 + home es rechazado por isReservedSlug", () => {
  const expected = [
    "admin", "api", "_next", "brand", "michis", "placeholders", "carrito",
    "catalogo", "categoria", "categorias", "checkout", "cuenta", "login",
    "register", "recuperar-contrasena", "verificar-correo", "pedido",
    "productos", "soporte", "home", "favicon.ico", "robots.txt",
    "sitemap.xml", "manifest.webmanifest", "icon", "apple-icon",
    "opengraph-image", "twitter-image",
  ];
  assert.equal(RESERVED_SLUGS.size, expected.length);
  for (const slug of expected) {
    assert.equal(isReservedSlug(slug), true, slug);
  }
  assert.equal(isReservedSlug("nosotros"), false);
});

test("los 10 códigos D19 tienen status y título", () => {
  const expected: ReadonlyArray<[string, number, string]> = [
    [PAGE_CONFLICT, 409, "La página cambió en otra sesión"],
    [PAGE_SLUG_TAKEN, 409, "El slug ya está en uso"],
    [PAGE_SLUG_RESERVED, 422, "El slug está reservado"],
    [PAGE_SLUG_IMMUTABLE, 409, "El slug no se puede cambiar tras publicar"],
    [CONTENT_HTML_TOO_LARGE, 422, "El HTML supera el tamaño máximo"],
    [PAGE_NOT_FOUND, 404, "Página no encontrada"],
    [PAGE_NOT_PUBLISHED, 409, "La página no está publicada"],
    [IMAGE_UPLOAD_NOT_CONFIGURED, 503, "La subida de imágenes no está configurada"],
    [IMAGE_TYPE_NOT_ALLOWED, 422, "Tipo de imagen no permitido"],
    [IMAGE_TOO_LARGE, 422, "La imagen supera el tamaño máximo"],
  ];
  assert.equal(new Set(expected.map(([code]) => code)).size, 10);
  for (const [code, status, title] of expected) {
    assert.equal(ERROR_HTTP_STATUS[code], status, code);
    assert.equal(defaultTitleForCode(code), title, code);
  }
});

test("tag y TTL de contenido", () => {
  assert.equal(CONTENT_PAGES_TAG, "content-pages");
  assert.equal(CONTENT_CACHE_TTL_SECONDS, 300);
  assert.equal(contentPageTag("terminos"), "content-page:terminos");
});

test("constants y content-tags son isomorfos (sin server-only ni next/cache)", () => {
  for (const file of [CONSTANTS_SRC, TAGS_SRC]) {
    const source = readFileSync(file, "utf8");
    assert.doesNotMatch(source, /from\s+["']server-only["']/);
    assert.doesNotMatch(source, /from\s+["']next\/cache["']/);
  }
});
