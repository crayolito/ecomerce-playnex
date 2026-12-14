import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  isValueAllowedForMode,
  validateAlt,
  validateExternalImageUrl,
} from "../../src/components/admin/image-field/validate-image.ts";

const SOURCE = readFileSync(
  new URL("../../src/components/admin/image-field/validate-image.ts", import.meta.url),
  "utf8",
);

test("AC-IF-11: validate-image es isomorfo, sin directivas ni APIs de cliente/servidor", () => {
  assert.doesNotMatch(SOURCE, /["']use client["']/);
  assert.doesNotMatch(SOURCE, /\bwindow\b/);
  assert.doesNotMatch(SOURCE, /\bdocument\b/);
  assert.doesNotMatch(SOURCE, /\bfetch\s*\(/);
  assert.doesNotMatch(SOURCE, /\bXMLHttpRequest\b/);
  assert.doesNotMatch(SOURCE, /["']node:/);
});

test("AC-IF-06: valida URLs externas https y rechaza esquemas/hosts prohibidos", () => {
  const accepted = [
    "https://cdn.example.com/img.png?v=1",
    "https://sub.example.co/path/a.webp",
    "https://8.8.8.8/x.png",
  ];
  for (const url of accepted) {
    assert.deepEqual(validateExternalImageUrl(url), { ok: true, value: url }, url);
  }

  const invalid = [
    "",
    "http://example.com/x.png",
    "javascript:alert(1)",
    "data:image/png;base64,AAAA",
    "blob:https://example.com/abc",
    "file:///etc/passwd",
    "//example.com/x.png",
    "https://user:pass@example.com/x.png",
    "https://example.com/a b.png",
    "https://example.com/\u0000x.png",
    "https://localhost/x.png",
    "https://foo.localhost/x.png",
    "https://a.local/x.png",
    "https://a.internal/x.png",
    "https://intranet/x.png",
    "https://127.0.0.1/x.png",
    "https://10.0.0.1/x.png",
    "https://172.16.5.4/x.png",
    "https://192.168.1.10/x.png",
    "https://169.254.169.254/latest/meta-data/",
    "https://100.64.0.1/x.png",
    "https://[::1]/x.png",
    "https://[fc00::1]/x.png",
    "https://[fe80::1]/x.png",
    "https://[::ffff:127.0.0.1]/x.png",
  ];
  for (const url of invalid) {
    assert.deepEqual(validateExternalImageUrl(url), { ok: false, code: "IMAGE_URL_INVALID" }, url);
  }
});

test("AC-IF-06: longitud máxima 2048 acepta 2048 y rechaza 2049; configurable", () => {
  const prefix = "https://example.com/";
  const exact = prefix + "a".repeat(2048 - prefix.length);
  const over = prefix + "a".repeat(2049 - prefix.length);
  assert.equal(validateExternalImageUrl(exact).ok, true);
  assert.deepEqual(validateExternalImageUrl(over), { ok: false, code: "IMAGE_URL_INVALID" });
  const short = validateExternalImageUrl("https://example.com/abc", { maxUrlLength: 10 });
  assert.deepEqual(short, { ok: false, code: "IMAGE_URL_INVALID" });
});

test("AC-IF-06/12: cloudinary-only rechaza cualquier URL externa con IMAGE_URL_NOT_ALLOWED", () => {
  assert.deepEqual(validateExternalImageUrl("https://cdn.example.com/a.png", { mode: "cloudinary-only" }), {
    ok: false,
    code: "IMAGE_URL_NOT_ALLOWED",
  });
  assert.deepEqual(validateExternalImageUrl("http://mal", { mode: "cloudinary-only" }), {
    ok: false,
    code: "IMAGE_URL_NOT_ALLOWED",
  });
  assert.equal(
    isValueAllowedForMode({ kind: "external", url: "https://cdn.example.com/a.png", width: null, height: null }, "cloudinary-only"),
    false,
  );
  assert.equal(
    isValueAllowedForMode(
      { kind: "cloudinary", publicId: "playnexstore/content/a", secureUrl: "https://res.cloudinary.com/demo/image/upload/a.jpg", format: "jpg", width: 10, height: 10, bytes: 1 },
      "cloudinary-only",
    ),
    true,
  );
});

test("AC-IF-08/11: validateAlt exige alt con imagen y respeta 160 caracteres", () => {
  assert.deepEqual(validateAlt("", { hasImage: false, requireAlt: true }), { ok: true, value: "" });
  assert.deepEqual(validateAlt("   ", { hasImage: true, requireAlt: true }), {
    ok: false,
    code: "IMAGE_ALT_REQUIRED",
  });
  assert.deepEqual(validateAlt("", { hasImage: true, requireAlt: false }), { ok: true, value: "" });
  assert.deepEqual(validateAlt("Portada", { hasImage: true, requireAlt: true }), {
    ok: true,
    value: "Portada",
  });
  assert.equal(validateAlt("a".repeat(160), { hasImage: true, requireAlt: true }).ok, true);
  assert.deepEqual(validateAlt("a".repeat(161), { hasImage: true, requireAlt: true }), {
    ok: false,
    code: "IMAGE_ALT_TOO_LONG",
  });
});
