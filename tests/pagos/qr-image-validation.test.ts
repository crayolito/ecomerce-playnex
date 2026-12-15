import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { PAYMENT_QR_INVALID } from "../../src/lib/errors/codes.ts";
import {
  detectPaymentQrSignature,
  isValidPaymentPublicId,
  normalizeUploadFolder,
  parseJpegDimensions,
  parsePngDimensions,
  PAYMENT_QR_MAX_BYTES,
  PAYMENT_QR_MAX_DIMENSION,
  PAYMENT_QR_MIN_DIMENSION,
  sha256Hex,
  validatePaymentQrMetadata,
  verifyQrBytes,
} from "../../src/features/payments/domain/qr-image-validation.ts";

const FOLDER = "playnexstore";
const VALID_SHA = "a".repeat(64);

function base(overrides: Record<string, unknown> = {}) {
  return {
    publicId: "playnexstore/payments/qr-v1.png",
    format: "png",
    width: 512,
    height: 512,
    bytes: 1024,
    sha256: VALID_SHA,
    ...overrides,
  };
}

function makePng(width: number, height: number, extraBytes = 0): Buffer {
  const buf = Buffer.alloc(33 + extraBytes);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0);
  buf.writeUInt32BE(13, 8);
  buf.write("IHDR", 12, "ascii");
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  return buf;
}

function makeJpeg(width: number, height: number): Buffer {
  const buf = Buffer.alloc(21);
  buf[0] = 0xff;
  buf[1] = 0xd8;
  buf[2] = 0xff;
  buf[3] = 0xc0;
  buf.writeUInt16BE(17, 4);
  buf[6] = 0x08;
  buf.writeUInt16BE(height, 7);
  buf.writeUInt16BE(width, 9);
  buf[11] = 0x03;
  return buf;
}

test("U1.4 Enmienda 2: metadata acepta jpg/jpeg/png", () => {
  for (const format of ["jpg", "jpeg", "png"]) {
    assert.deepEqual(
      validatePaymentQrMetadata(base({ format }), { uploadFolder: FOLDER }),
      { ok: true },
    );
  }
});

test("U1.4: metadata rechaza webp y otros formatos con PAYMENT_QR_INVALID", () => {
  for (const format of ["webp", "gif", "svg", "html", "PNG", ""]) {
    const result = validatePaymentQrMetadata(base({ format }), { uploadFolder: FOLDER });
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.equal(result.code, PAYMENT_QR_INVALID);
      assert.equal(result.reason, "format");
    }
  }
});

test("U1.4: bordes de bytes: 0, 5MB, 5MB+1", () => {
  assert.equal(validatePaymentQrMetadata(base({ bytes: 0 }), { uploadFolder: FOLDER }).ok, false);
  assert.equal(
    validatePaymentQrMetadata(base({ bytes: PAYMENT_QR_MAX_BYTES }), { uploadFolder: FOLDER }).ok,
    true,
  );
  const over = validatePaymentQrMetadata(
    base({ bytes: PAYMENT_QR_MAX_BYTES + 1 }),
    { uploadFolder: FOLDER },
  );
  assert.equal(over.ok, false);
  if (!over.ok) assert.equal(over.reason, "bytes");
});

test("U1.4: bordes de dimensiones 0, 256, 4096, 4097 y píxeles", () => {
  for (const [width, height, ok, reason] of [
    [0, 256, false, "width"],
    [PAYMENT_QR_MIN_DIMENSION, PAYMENT_QR_MIN_DIMENSION, true, null],
    [PAYMENT_QR_MAX_DIMENSION, PAYMENT_QR_MAX_DIMENSION, true, null],
    [PAYMENT_QR_MAX_DIMENSION + 1, 256, false, "width"],
    [256, PAYMENT_QR_MAX_DIMENSION + 1, false, "height"],
    [4097, 4097, false, "width"],
    [300, 300, true, null],
  ] as const) {
    const result = validatePaymentQrMetadata(base({ width, height }), { uploadFolder: FOLDER });
    assert.equal(result.ok, ok, `${width}x${height}`);
    if (!ok && !result.ok) assert.equal(result.reason, reason);
  }
  // 4096*4096 = 16 MP exacto permitido; combinación que supera el tope pero con dims válidas no existe
  // dentro de [256,4096] (máximo producto = 16 MP), así que el CHECK de píxeles solo puede fallar con
  // entradas no acotadas; validamos la constante.
  assert.equal(PAYMENT_QR_MAX_DIMENSION * PAYMENT_QR_MAX_DIMENSION, 16_777_216);
});

test("U1.4: public_id allowlist, traversal y otra carpeta", () => {
  assert.equal(isValidPaymentPublicId("playnexstore/payments/qr-1.png", FOLDER), true);
  for (const bad of [
    "../payments/qr.png",
    "/playnexstore/payments/qr.png",
    "playnexstore/payments/../secret.png",
    "playnexstore/content/qr.png",
    "otracarpeta/payments/qr.png",
    "payments/qr.png",
    "playnexstore/payments/",
    "playnexstore/payments/qr.png?x=1",
    "playnexstore/payments/qr\\x.png",
    123,
    null,
  ]) {
    assert.equal(isValidPaymentPublicId(bad, FOLDER), false, String(bad));
    const result = validatePaymentQrMetadata(base({ publicId: bad }), { uploadFolder: FOLDER });
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.reason, "public_id");
  }
  assert.equal(normalizeUploadFolder("playnexstore"), "playnexstore");
  assert.equal(normalizeUploadFolder("/playnexstore/"), "playnexstore");
  assert.equal(normalizeUploadFolder("../bad"), null);
  assert.equal(isValidPaymentPublicId("playnexstore/payments/qr.png", "../bad"), false);
});

test("U1.4: sha256 debe ser hex de 64 caracteres", () => {
  for (const sha256 of ["", "abc", "g".repeat(64), "a".repeat(63), "a".repeat(65), 123]) {
    const result = validatePaymentQrMetadata(base({ sha256 }), { uploadFolder: FOLDER });
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.reason, "sha256");
  }
  assert.equal(
    validatePaymentQrMetadata(base({ sha256: "A".repeat(64) }), { uploadFolder: FOLDER }).ok,
    true,
  );
});

test("U1.4: firmas y parsers de dimensiones PNG/JPEG", () => {
  const png = makePng(512, 256);
  assert.equal(detectPaymentQrSignature(png), "png");
  assert.deepEqual(parsePngDimensions(png), { width: 512, height: 256 });

  const jpeg = makeJpeg(300, 400);
  assert.equal(detectPaymentQrSignature(jpeg), "jpeg");
  assert.deepEqual(parseJpegDimensions(jpeg), { width: 300, height: 400 });

  assert.equal(parsePngDimensions(Buffer.from("garbage")), null);
  assert.equal(parseJpegDimensions(Buffer.from("garbage")), null);
});

test("U1.4/AC-PC-30: verifyQrBytes acepta PNG/JPEG con sha256 correcto y rechaza el resto", () => {
  const png = makePng(512, 512);
  const pngHash = sha256Hex(png);
  const okPng = verifyQrBytes(png, { expectedSha256: pngHash });
  assert.equal(okPng.ok, true);
  if (okPng.ok) {
    assert.equal(okPng.format, "png");
    assert.deepEqual(okPng.dimensions, { width: 512, height: 512 });
  }

  const jpeg = makeJpeg(512, 512);
  const okJpeg = verifyQrBytes(jpeg, { expectedSha256: sha256Hex(jpeg) });
  assert.equal(okJpeg.ok, true);
  if (okJpeg.ok) assert.equal(okJpeg.format, "jpeg");

  const wrongHash = verifyQrBytes(png, { expectedSha256: "b".repeat(64) });
  assert.equal(wrongHash.ok, false);
  if (!wrongHash.ok) {
    assert.equal(wrongHash.code, PAYMENT_QR_INVALID);
    assert.equal(wrongHash.reason, "hash_mismatch");
  }

  for (const bad of [
    Buffer.from("RIFF....WEBP"),
    Buffer.from("<html><body>hola</body></html>"),
    Buffer.from("<svg xmlns=\"http://www.w3.org/2000/svg\"></svg>"),
    Buffer.from(""),
  ]) {
    const result = verifyQrBytes(bad, {
      expectedSha256: createHash("sha256").update(bad).digest("hex"),
    });
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.code, PAYMENT_QR_INVALID);
  }

  const huge = Buffer.alloc(PAYMENT_QR_MAX_BYTES + 1);
  const tooLarge = verifyQrBytes(huge, { expectedSha256: VALID_SHA });
  assert.equal(tooLarge.ok, false);
  if (!tooLarge.ok) assert.equal(tooLarge.reason, "too_large");
});
