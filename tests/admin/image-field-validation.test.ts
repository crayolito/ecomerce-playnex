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

import {
  validateDimensions,
  validateImageFileMetadata,
  validateImageReference,
  validateUploadedImage,
  validateUploadSignature,
} from "../../src/components/admin/image-field/validate-image.ts";

const VALID_SIGNATURE = {
  cloudName: "demo",
  apiKey: "123456789",
  timestamp: 1_700_000_000,
  signature: "a".repeat(40),
  folder: "playnexstore/content",
  allowedFormats: "jpg,jpeg,png,webp",
  maxFileSize: 5_242_880,
};

const VALID_UPLOAD = {
  resource_type: "image",
  public_id: "playnexstore/content/foto",
  secure_url: "https://res.cloudinary.com/demo/image/upload/v1/playnexstore/content/foto.jpg",
  format: "jpg",
  bytes: 1234,
  width: 800,
  height: 600,
};

test("AC-IF-03: metadata valida MIME/tamaño con boundary 5 MiB y defaults", () => {
  assert.deepEqual(validateImageFileMetadata({ mimeType: "image/jpeg", byteSize: 5_242_880 }), {
    ok: true,
    value: { format: "jpg" },
  });
  assert.deepEqual(validateImageFileMetadata({ mimeType: "image/jpeg", byteSize: 5_242_881 }), {
    ok: false,
    code: "IMAGE_TOO_LARGE",
  });
  assert.deepEqual(validateImageFileMetadata({ mimeType: "image/png", byteSize: 0 }), {
    ok: false,
    code: "IMAGE_EMPTY",
  });
  for (const mimeType of ["image/svg+xml", "image/gif", "image/heic", "image/avif", "text/plain"]) {
    assert.deepEqual(validateImageFileMetadata({ mimeType, byteSize: 10 }), {
      ok: false,
      code: "IMAGE_TYPE_NOT_ALLOWED",
    }, mimeType);
  }
  assert.equal(
    validateImageFileMetadata({ mimeType: "image/avif", byteSize: 10 }, { allowedFormats: ["avif"] }).ok,
    true,
  );
});

test("AC-IF-07/11: dimensiones toleran null y aplican constraints/pixels", () => {
  assert.deepEqual(validateDimensions({ width: null, height: null }), {
    ok: true,
    value: { width: null, height: null },
  });
  assert.deepEqual(validateDimensions({ width: 0, height: 10 }), {
    ok: false,
    code: "IMAGE_DIMENSIONS_INVALID",
  });
  assert.deepEqual(validateDimensions({ width: 10, height: 10 }, { minWidth: 20 }), {
    ok: false,
    code: "IMAGE_DIMENSIONS_INVALID",
  });
  assert.deepEqual(
    validateDimensions({ width: 4001, height: 4000 }, { maxPixels: 16_000_000 }),
    { ok: false, code: "IMAGE_DIMENSIONS_INVALID" },
  );
  assert.equal(
    validateDimensions({ width: 256, height: 256 }, { minWidth: 256, maxWidth: 4096, maxPixels: 16_000_000 }).ok,
    true,
  );
});

test("AC-IF-04: firma valida allowlist exacta, rechaza apiSecret/claves extra y host errors", () => {
  assert.deepEqual(validateUploadSignature({ ok: true, data: VALID_SIGNATURE }), {
    ok: true,
    value: VALID_SIGNATURE,
  });
  assert.deepEqual(validateUploadSignature({ ok: false, error: { code: "REAUTH_REQUIRED", correlationId: "c1" } }), {
    ok: false,
    code: "REAUTH_REQUIRED",
  });
  assert.deepEqual(validateUploadSignature({ ok: false, error: {} }), {
    ok: false,
    code: "IMAGE_SERVER_ERROR",
  });
  assert.deepEqual(
    validateUploadSignature({ ok: true, data: { ...VALID_SIGNATURE, apiSecret: "nope" } }),
    { ok: false, code: "IMAGE_SIGNATURE_INVALID" },
  );
  assert.deepEqual(
    validateUploadSignature({ ok: true, data: { ...VALID_SIGNATURE, folder: "playnexstore/../x" } }),
    { ok: false, code: "IMAGE_SIGNATURE_INVALID" },
  );
  assert.deepEqual(
    validateUploadSignature({ ok: true, data: { ...VALID_SIGNATURE, allowedFormats: "svg" } }),
    { ok: false, code: "IMAGE_SIGNATURE_INVALID" },
  );
  assert.deepEqual(
    validateUploadSignature({ ok: true, data: { ...VALID_SIGNATURE, maxFileSize: 9_999_999 } }),
    { ok: false, code: "IMAGE_SIGNATURE_INVALID" },
  );
  const { maxFileSize: _omit, ...missing } = VALID_SIGNATURE;
  void _omit;
  assert.deepEqual(validateUploadSignature({ ok: true, data: missing }), {
    ok: false,
    code: "IMAGE_SIGNATURE_INVALID",
  });
});

test("AC-IF-04/11: respuesta Cloudinary valida tipo, URL, carpeta, formato, bytes y dimensiones", () => {
  const opts = { cloudName: "demo", expectedFolder: "playnexstore/content" };
  const ok = validateUploadedImage(VALID_UPLOAD, opts);
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.value.publicId, "playnexstore/content/foto");
    assert.equal(ok.value.bytes, 1234);
  }
  const rejected: Array<[Record<string, unknown>, string]> = [
    [{ ...VALID_UPLOAD, resource_type: "video" }, "IMAGE_UPLOAD_FAILED"],
    [{ ...VALID_UPLOAD, public_id: "playnexstore/content/../x" }, "IMAGE_UPLOAD_FAILED"],
    [{ ...VALID_UPLOAD, public_id: "playnexstore/other/foto" }, "IMAGE_UPLOAD_FAILED"],
    [{ ...VALID_UPLOAD, secure_url: "http://res.cloudinary.com/demo/image/upload/x.jpg" }, "IMAGE_UPLOAD_FAILED"],
    [{ ...VALID_UPLOAD, secure_url: "https://evil.example/demo/image/upload/x.jpg" }, "IMAGE_UPLOAD_FAILED"],
    [{ ...VALID_UPLOAD, format: "svg" }, "IMAGE_TYPE_NOT_ALLOWED"],
    [{ ...VALID_UPLOAD, bytes: 5_242_881 }, "IMAGE_TOO_LARGE"],
    [{ ...VALID_UPLOAD, width: 0 }, "IMAGE_DIMENSIONS_INVALID"],
  ];
  for (const [raw, code] of rejected) {
    assert.deepEqual(validateUploadedImage(raw, opts), { ok: false, code }, String(raw.public_id));
  }
  assert.deepEqual(
    validateUploadedImage({ ...VALID_UPLOAD, width: 4000, height: 5000 }, {
      ...opts,
      constraints: { maxPixels: 16_000_000 },
    }),
    { ok: false, code: "IMAGE_DIMENSIONS_INVALID" },
  );
});

test("AC-IF-11: validateImageReference revalida external/cloudinary y modo", () => {
  assert.deepEqual(
    validateImageReference({ kind: "external", url: "https://cdn.example.com/a.png" }, { mode: "cloudinary-only" }),
    { ok: false, code: "IMAGE_URL_NOT_ALLOWED" },
  );
  assert.deepEqual(
    validateImageReference({ kind: "external", url: "https://localhost/x.png" }, { mode: "upload-or-url" }),
    { ok: false, code: "IMAGE_URL_INVALID" },
  );
  const ext = validateImageReference(
    { kind: "external", url: "https://cdn.example.com/a.png", width: 10.5, height: -2 },
    { mode: "upload-or-url" },
  );
  assert.deepEqual(ext, {
    ok: true,
    value: { kind: "external", url: "https://cdn.example.com/a.png", width: null, height: null },
  });
  const cloud = validateImageReference(
    {
      kind: "cloudinary",
      publicId: "playnexstore/content/foto",
      secureUrl: "https://res.cloudinary.com/demo/image/upload/v1/playnexstore/content/foto.jpg",
      format: "jpg",
      bytes: 1234,
      width: 800,
      height: 600,
    },
    { mode: "cloudinary-only", cloudName: "demo", expectedFolder: "playnexstore/content" },
  );
  assert.equal(cloud.ok, true);
  assert.deepEqual(
    validateImageReference({ kind: "cloudinary", publicId: "../x", format: "jpg" }, { mode: "cloudinary-only" }),
    { ok: false, code: "IMAGE_UPLOAD_FAILED" },
  );
  assert.deepEqual(
    validateImageReference(
      { kind: "cloudinary", publicId: "playnexstore/content/x", format: "jpg", secureUrl: "http://x" },
      { mode: "cloudinary-only", cloudName: "demo" },
    ),
    { ok: false, code: "IMAGE_UPLOAD_FAILED" },
  );
  assert.deepEqual(
    validateImageReference({ kind: "weird" } as unknown as { kind: "external"; [k: string]: unknown }, {
      mode: "upload-or-url",
    }),
    { ok: false, code: "IMAGE_UPLOAD_FAILED" },
  );
});
