import assert from "node:assert/strict";
import { test } from "node:test";
import {
  isSafePublicId,
  resolveImageSource,
  validateAssetPath,
  validateExternalImageUrl,
  validateImageSource,
  validatePublicId,
} from "../../src/features/shop-home/lib/image-source";

test("T-08 allowlist de assets: permitidos y denegados", () => {
  for (const allowed of [
    "/brand/logo.jpeg",
    "/placeholders/slide-gift.svg",
    "/placeholders/slide-mobile.svg",
    "/placeholders/product-gift.svg",
  ]) {
    const result = validateAssetPath(allowed);
    assert.equal(result.ok, true, allowed);
    if (result.ok) assert.equal(result.value, allowed);
  }
  for (const denied of [
    "/brand/logo.png",
    "/placeholders/../brand/logo.jpeg",
    "/placeholders/slide-gift.svg?x=1",
    "/placeholders/SLIDE.svg",
    "/placeholders/sub/slide.svg",
    "/etc/passwd",
    "/placeholders/slide_gift.svg",
    "",
    "javascript:alert(1)",
    null,
    42,
  ]) {
    const result = validateAssetPath(denied);
    assert.equal(result.ok, false, JSON.stringify(denied));
    if (!result.ok) assert.match(result.error, /allowlist/);
  }
});

test("T-08 public_id seguro: acepta segmentos válidos y rechaza .., //, bordes y query", () => {
  assert.equal(isSafePublicId("playnexstore/home/abc_123"), true);
  assert.deepEqual(validatePublicId("playnexstore/home/abc_123"), {
    ok: true,
    value: "playnexstore/home/abc_123",
  });
  for (const bad of [
    "../secret",
    "playnexstore/../secret",
    "a//b",
    "/leading",
    "trailing/",
    "a?x=1",
    "a#frag",
    "a\\b",
    "a b",
    "",
    "a".repeat(201),
    ".",
    "..",
    null,
  ]) {
    assert.equal(isSafePublicId(bad), false, String(bad));
    const result = validatePublicId(bad);
    assert.equal(result.ok, false, String(bad));
  }
});

test("T-08 URL externa: solo https absoluta sin userinfo/#/protocol-relative/esquemas peligrosos y ≤500", () => {
  const good = "https://cdn.example.com/img/hero.webp?v=2";
  assert.deepEqual(validateExternalImageUrl(good), { ok: true, value: good });
  for (const bad of [
    "http://example.com/a.png",
    "https://user:pass@example.com/a.png",
    "https://example.com/a.png#frag",
    "//example.com/a.png",
    "javascript:alert(1)",
    "data:image/png;base64,AAAA",
    "https://example.com/a.png ",
    "https://",
    "",
    `https://example.com/${"a".repeat(500)}`,
    null,
  ]) {
    const result = validateExternalImageUrl(bad);
    assert.equal(result.ok, false, String(bad));
    if (!result.ok) assert.match(result.error, /https/);
  }
});

test("T-08 validateImageSource: allowlist, public_id, dimensiones y alt", () => {
  const okAsset = validateImageSource(
    { kind: "asset", path: "/brand/logo.jpeg" },
    "Logo de PlayNexStore",
  );
  assert.equal(okAsset.ok, true);

  const assetDenied = validateImageSource(
    { kind: "asset", path: "/placeholders/nope.gif" },
    "Alt",
  );
  assert.equal(assetDenied.ok, false);
  if (!assetDenied.ok) {
    assert.ok(assetDenied.errors.some((e) => e.path === "path"));
  }

  const publicIdBad = validateImageSource(
    {
      kind: "cloudinary",
      publicId: "playnexstore/../secret",
      version: 1,
      format: "webp",
      width: 1200,
      height: 480,
    },
    "Hero",
  );
  assert.equal(publicIdBad.ok, false);
  if (!publicIdBad.ok) {
    assert.ok(publicIdBad.errors.some((e) => e.path === "publicId"));
  }

  const badDims = validateImageSource(
    {
      kind: "external",
      url: "https://cdn.example.com/a.png",
      width: 0,
      height: 10001,
    },
    "Alt",
  );
  assert.equal(badDims.ok, false);
  if (!badDims.ok) {
    assert.ok(badDims.errors.some((e) => e.path === "width"));
    assert.ok(badDims.errors.some((e) => e.path === "height"));
  }

  const badUrl = validateImageSource(
    {
      kind: "external",
      url: "http://insecure.example.com/a.png",
      width: 100,
      height: 100,
    },
    "Alt",
  );
  assert.equal(badUrl.ok, false);
  if (!badUrl.ok) {
    assert.ok(badUrl.errors.some((e) => e.path === "url"));
  }

  for (const badAlt of ["", "   ", "x".repeat(161), " con espacio", 7]) {
    const result = validateImageSource(
      { kind: "asset", path: "/placeholders/slide-gift.svg" },
      badAlt,
    );
    assert.equal(result.ok, false, JSON.stringify(badAlt));
    if (!result.ok) {
      assert.ok(result.errors.some((e) => e.path === "alt"));
    }
  }

  const okCloudinary = validateImageSource(
    {
      kind: "cloudinary",
      publicId: "playnexstore/home/abc_123",
      version: 12,
      format: "webp",
      width: 1200,
      height: 480,
    },
    "Hero",
  );
  assert.equal(okCloudinary.ok, true);
});

test("T-08 resolveImageSource: asset allowlist, cloudinary con/sin cloud name, external y fallback local", () => {
  const asset = resolveImageSource(
    { kind: "asset", path: "/placeholders/slide-gift.svg" },
    { alt: "Slide" },
  );
  assert.deepEqual(asset, {
    src: "/placeholders/slide-gift.svg",
    width: 1200,
    height: 480,
    alt: "Slide",
  });
  const logo = resolveImageSource(
    { kind: "asset", path: "/brand/logo.jpeg" },
    { alt: "Logo" },
  );
  assert.deepEqual(logo, {
    src: "/brand/logo.jpeg",
    width: 1254,
    height: 1254,
    alt: "Logo",
  });

  const cloudinary = resolveImageSource(
    {
      kind: "cloudinary",
      publicId: "playnexstore/home/abc_123",
      version: 12,
      format: "webp",
      width: 1200,
      height: 480,
    },
    { alt: "Hero", cloudName: "demo" },
  );
  assert.deepEqual(cloudinary, {
    src:
      "https://res.cloudinary.com/demo/image/upload/f_auto,q_auto/v12/playnexstore/home/abc_123",
    width: 1200,
    height: 480,
    alt: "Hero",
  });

  const noCloud = resolveImageSource(
    {
      kind: "cloudinary",
      publicId: "playnexstore/home/abc_123",
      version: null,
      format: "jpg",
      width: 800,
      height: 600,
    },
    { alt: "Hero", cloudName: "" },
  );
  assert.deepEqual(noCloud, {
    src: "/brand/logo.jpeg",
    width: 400,
    height: 300,
    alt: "Hero",
  });

  const invalidCloud = resolveImageSource(
    {
      kind: "cloudinary",
      publicId: "playnexstore/home/abc_123",
      version: null,
      format: "jpg",
      width: 800,
      height: 600,
    },
    { alt: "Hero", cloudName: "evil.example.com" },
  );
  assert.equal(invalidCloud.src, "/brand/logo.jpeg");

  const badPublicId = resolveImageSource(
    {
      kind: "cloudinary",
      publicId: "playnexstore/../secret",
      version: null,
      format: "jpg",
      width: 800,
      height: 600,
    },
    { alt: "Hero", cloudName: "demo" },
  );
  assert.equal(badPublicId.src, "/brand/logo.jpeg");

  const external = resolveImageSource(
    {
      kind: "external",
      url: "https://cdn.example.com/a.png",
      width: 640,
      height: 360,
    },
    { alt: "Externa" },
  );
  assert.deepEqual(external, {
    src: "https://cdn.example.com/a.png",
    width: 640,
    height: 360,
    alt: "Externa",
  });

  const badExternal = resolveImageSource(
    {
      kind: "external",
      url: "javascript:alert(1)",
      width: 640,
      height: 360,
    },
    { alt: "Mala", fallback: { src: "/brand/logo.jpeg", width: 40, height: 40 } },
  );
  assert.deepEqual(badExternal, {
    src: "/brand/logo.jpeg",
    width: 40,
    height: 40,
    alt: "Mala",
  });
});
