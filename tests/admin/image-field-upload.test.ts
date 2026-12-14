import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { ImageFieldFailure } from "../../src/components/admin/image-field/codes.ts";
import type { UploadSignature } from "../../src/components/admin/image-field/types.ts";
import { uploadToCloudinary } from "../../src/components/admin/image-field/upload-to-cloudinary.ts";

type ProgressEventLike = { lengthComputable: boolean; loaded: number; total: number };

class FakeXHR {
  static instances: FakeXHR[] = [];
  method = "";
  url = "";
  async = false;
  status = 0;
  responseText = "";
  response: unknown = null;
  aborted = false;
  sentBody: FormData | null = null;
  upload: { onprogress: ((event: ProgressEventLike) => void) | null } = { onprogress: null };
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  ontimeout: (() => void) | null = null;
  onabort: (() => void) | null = null;

  constructor() {
    FakeXHR.instances.push(this);
  }
  open(method: string, url: string, async: boolean): void {
    this.method = method;
    this.url = url;
    this.async = async;
  }
  send(body?: Document | XMLHttpRequestBodyInit | null): void {
    if (body instanceof FormData) this.sentBody = body;
  }
  abort(): void {
    this.aborted = true;
    this.onabort?.();
  }
  fireProgress(loaded: number, total: number, lengthComputable = true): void {
    this.upload.onprogress?.({ lengthComputable, loaded, total });
  }
  fireLoad(status: number, body: unknown): void {
    this.status = status;
    if (typeof body === "string") this.responseText = body;
    else {
      this.response = body;
      this.responseText = JSON.stringify(body);
    }
    this.onload?.();
  }
}

const SIGNATURE: UploadSignature = {
  cloudName: "demo",
  apiKey: "123456789",
  timestamp: 1_700_000_000,
  signature: "a".repeat(40),
  folder: "playnexstore/content",
  allowedFormats: "jpg,jpeg,png,webp",
  maxFileSize: 5_242_880,
};

const RESPONSE = {
  resource_type: "image",
  public_id: "playnexstore/content/foto",
  secure_url: "https://res.cloudinary.com/demo/image/upload/v1/playnexstore/content/foto.png",
  format: "png",
  bytes: 42,
  width: 640,
  height: 480,
};

function makeFile(): File {
  return new File(["imagen"], "foto.png", { type: "image/png" });
}

const originalXhr = Object.getOwnPropertyDescriptor(globalThis, "XMLHttpRequest");

beforeEach(() => {
  FakeXHR.instances = [];
  Object.defineProperty(globalThis, "XMLHttpRequest", {
    value: FakeXHR,
    configurable: true,
    writable: true,
  });
});

afterEach(() => {
  if (originalXhr) Object.defineProperty(globalThis, "XMLHttpRequest", originalXhr);
  else Reflect.deleteProperty(globalThis, "XMLHttpRequest");
});

test("AC-IF-04/05: envía FormData exacto a Cloudinary sin api_secret y valida la respuesta", async () => {
  const promise = uploadToCloudinary({ file: makeFile(), signature: SIGNATURE });
  const xhr = FakeXHR.instances[0];
  assert.ok(xhr);
  assert.equal(xhr.method, "POST");
  assert.equal(xhr.url, "https://api.cloudinary.com/v1_1/demo/image/upload");
  assert.equal(xhr.async, true);
  assert.ok(xhr.sentBody);
  const entries = new Map<string, unknown>();
  for (const [key, value] of xhr.sentBody.entries()) entries.set(key, value);
  assert.deepEqual(
    [...entries.keys()].sort(),
    ["allowed_formats", "api_key", "file", "folder", "max_file_size", "signature", "timestamp"],
  );
  assert.equal(entries.get("api_key"), "123456789");
  assert.equal(entries.get("timestamp"), "1700000000");
  assert.equal(entries.get("signature"), "a".repeat(40));
  assert.equal(entries.get("folder"), "playnexstore/content");
  assert.equal(entries.get("allowed_formats"), "jpg,jpeg,png,webp");
  assert.equal(entries.get("max_file_size"), "5242880");
  assert.ok(entries.get("file") instanceof File);
  assert.equal(entries.has("api_secret"), false);

  xhr.fireLoad(200, RESPONSE);
  const value = await promise;
  assert.equal(value.kind, "cloudinary");
  assert.equal(value.publicId, "playnexstore/content/foto");
  assert.equal(value.secureUrl, RESPONSE.secure_url);
  assert.equal(value.width, 640);
  assert.equal(value.bytes, 42);
});

test("AC-IF-04: transformation solo se envía si la firma lo trae", async () => {
  const p1 = uploadToCloudinary({
    file: makeFile(),
    signature: { ...SIGNATURE, transformation: "c_limit,w_800" },
  });
  const body1 = FakeXHR.instances[0].sentBody;
  assert.equal(body1?.get("transformation"), "c_limit,w_800");
  FakeXHR.instances[0].fireLoad(200, RESPONSE);
  await p1;

  const p2 = uploadToCloudinary({ file: makeFile(), signature: SIGNATURE });
  const body2 = FakeXHR.instances[1].sentBody;
  assert.equal(body2?.has("transformation"), false);
  FakeXHR.instances[1].fireLoad(200, RESPONSE);
  await p2;
});

test("AC-IF-05: reporta progreso entero 0..100 y null si no es computable", async () => {
  const seen: Array<number | null> = [];
  const promise = uploadToCloudinary({
    file: makeFile(),
    signature: SIGNATURE,
    onProgress: (p) => seen.push(p),
  });
  const xhr = FakeXHR.instances[0];
  xhr.fireProgress(50, 100);
  xhr.fireProgress(200, 100);
  xhr.fireProgress(-10, 100);
  xhr.fireProgress(1, 0, true);
  xhr.fireProgress(10, 100, false);
  assert.deepEqual(seen, [50, 100, 0, null, null]);
  xhr.fireLoad(200, RESPONSE);
  await promise;
});

test("AC-IF-05: AbortSignal.abort cancela, llama xhr.abort y rechaza ABORTED", async () => {
  const controller = new AbortController();
  const promise = uploadToCloudinary({
    file: makeFile(),
    signature: SIGNATURE,
    signal: controller.signal,
  });
  const xhr = FakeXHR.instances[0];
  controller.abort();
  assert.equal(xhr.aborted, true);
  await assert.rejects(
    promise,
    (err: unknown) => err instanceof ImageFieldFailure && err.code === "ABORTED",
  );
});

test("AC-IF-05: señal ya abortada rechaza sin abrir XHR", async () => {
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(
    uploadToCloudinary({ file: makeFile(), signature: SIGNATURE, signal: controller.signal }),
    (err: unknown) => err instanceof ImageFieldFailure && err.code === "ABORTED",
  );
  assert.equal(FakeXHR.instances.length, 0);
});

test("AC-IF-05: error HTTP, red, timeout, JSON inválido y respuesta inválida", async () => {
  const cases: Array<[string, (xhr: FakeXHR) => void, string]> = [
    ["http-500", (xhr) => xhr.fireLoad(500, "cuerpo-sensible"), "IMAGE_UPLOAD_FAILED"],
    ["json", (xhr) => xhr.fireLoad(200, "{no-es-json"), "IMAGE_UPLOAD_FAILED"],
    ["network", (xhr) => xhr.onerror?.(), "IMAGE_UPLOAD_FAILED"],
    ["timeout", (xhr) => xhr.ontimeout?.(), "IMAGE_UPLOAD_FAILED"],
    ["folder", (xhr) => xhr.fireLoad(200, { ...RESPONSE, public_id: "playnexstore/otro/foto" }), "IMAGE_UPLOAD_FAILED"],
    ["format", (xhr) => xhr.fireLoad(200, { ...RESPONSE, format: "svg" }), "IMAGE_TYPE_NOT_ALLOWED"],
  ];
  for (const [label, trigger, expectedCode] of cases) {
    const promise = uploadToCloudinary({ file: makeFile(), signature: SIGNATURE });
    const xhr = FakeXHR.instances[FakeXHR.instances.length - 1];
    assert.ok(xhr);
    trigger(xhr);
    await assert.rejects(promise, (err: unknown) => {
      assert.ok(err instanceof ImageFieldFailure, label);
      assert.equal(err.code, expectedCode, label);
      assert.doesNotMatch(err.message, /cuerpo-sensible|no-es-json/);
      return true;
    });
  }
});

test("AC-IF-05: al terminar limpia el listener del AbortSignal", async () => {
  const controller = new AbortController();
  const promise = uploadToCloudinary({
    file: makeFile(),
    signature: SIGNATURE,
    signal: controller.signal,
  });
  const xhr = FakeXHR.instances[0];
  xhr.fireLoad(200, RESPONSE);
  await promise;
  controller.abort();
  assert.equal(xhr.aborted, false);
});
