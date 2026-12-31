import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ERROR_HTTP_STATUS,
  HOME_CONFLICT,
  HOME_IMAGE_INVALID,
  HOME_PROMO_LIMIT,
  HOME_INVALID,
  HOME_UPLOAD_UNAVAILABLE,
  HOME_VERSION_NOT_FOUND,
  defaultTitleForCode,
} from "../../src/lib/errors/codes.ts";

test("T-01 códigos HOME mapean status y título (contrato RFC 9457)", () => {
  const expected = [
    [HOME_INVALID, 422, "El contenido del home no es válido"],
    [HOME_CONFLICT, 409, "El borrador del home cambió en otra sesión"],
    [HOME_VERSION_NOT_FOUND, 404, "Versión del home no encontrada"],
    [HOME_UPLOAD_UNAVAILABLE, 503, "La subida de imágenes del home no está disponible"],
    [HOME_IMAGE_INVALID, 422, "La imagen del home no es válida"],
    [HOME_PROMO_LIMIT, 422, "Ya hay 12 ofertas destacadas en el home"],
  ] as const;
  for (const [code, status, title] of expected) {
    assert.equal(ERROR_HTTP_STATUS[code], status, code);
    assert.equal(defaultTitleForCode(code), title, code);
  }
});

test("T-01 no se renombran códigos existentes", () => {
  assert.equal(ERROR_HTTP_STATUS.VALIDATION_FAILED, 422);
  assert.equal(ERROR_HTTP_STATUS.CATALOG_CONFLICT, 409);
  assert.equal(ERROR_HTTP_STATUS.PAGE_CONFLICT, 409);
});
