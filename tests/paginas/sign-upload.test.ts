import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import {
  CLOUDINARY_CONTENT_FORMATS,
  CLOUDINARY_HOME_FORMATS,
  CLOUDINARY_IMAGE_MAX_BYTES,
} from "../../src/lib/html/constants.ts";
import {
  readCloudinaryUploadConfig,
  signCloudinaryUpload,
} from "../../src/lib/cloudinary/sign-upload.ts";

const ENV: NodeJS.ProcessEnv = {
  NODE_ENV: "test",
  CLOUDINARY_CLOUD_NAME: "demo-cloud",
  CLOUDINARY_API_KEY: "123456",
  CLOUDINARY_API_SECRET: "test-secret",
};
const FIXED_TS = 1_700_000_000;

test("vector SHA1(toSign + secret) independiente para content con timestamp fijo", () => {
  const sig = signCloudinaryUpload(
    {
      folderSuffix: "content",
      allowedFormats: CLOUDINARY_CONTENT_FORMATS,
      maxFileSize: CLOUDINARY_IMAGE_MAX_BYTES,
      timestamp: FIXED_TS,
    },
    ENV,
  );
  assert.ok(sig);
  assert.deepEqual(sig, {
    cloudName: "demo-cloud",
    apiKey: "123456",
    timestamp: FIXED_TS,
    signature: "5965f894f85656cc3860d595fd6e246446c1a969",
    folder: "playnexstore/content",
    allowedFormats: "jpg,jpeg,png,webp,avif",
    maxFileSize: 5_242_880,
  });
});

test("vector SHA1(toSign + secret) independiente para home y formats home", () => {
  const sig = signCloudinaryUpload(
    {
      folderSuffix: "home",
      allowedFormats: CLOUDINARY_HOME_FORMATS,
      maxFileSize: CLOUDINARY_IMAGE_MAX_BYTES,
      timestamp: FIXED_TS,
    },
    ENV,
  );
  assert.ok(sig);
  assert.equal(sig.folder, "playnexstore/home");
  assert.equal(sig.allowedFormats, "jpg,jpeg,png,webp");
  assert.equal(sig.signature, "272193b40e1b9a00bc6d52de48924e04b1489bbe");
});

test("transformación opcional entra en la firma y en la salida", () => {
  const sig = signCloudinaryUpload(
    {
      folderSuffix: "content",
      allowedFormats: CLOUDINARY_CONTENT_FORMATS,
      maxFileSize: CLOUDINARY_IMAGE_MAX_BYTES,
      transformation: "c_limit,w_1600,h_1600,c_fill,q_auto,f_auto",
      timestamp: FIXED_TS,
    },
    ENV,
  );
  assert.ok(sig);
  assert.equal(sig.signature, "1deb18aa25562191d16a8805aa0353797fcdba79");
  assert.equal(sig.transformation, "c_limit,w_1600,h_1600,c_fill,q_auto,f_auto");
  assert.ok(!("transformation" in (signCloudinaryUpload(
    {
      folderSuffix: "content",
      allowedFormats: CLOUDINARY_CONTENT_FORMATS,
      maxFileSize: CLOUDINARY_IMAGE_MAX_BYTES,
      timestamp: FIXED_TS,
    },
    ENV,
  ) ?? {})));
});

test("public_id determinista entra en la firma y en la salida", () => {
  const sig = signCloudinaryUpload(
    {
      folderSuffix: "products",
      allowedFormats: "jpg,jpeg,png,webp,avif",
      maxFileSize: CLOUDINARY_IMAGE_MAX_BYTES,
      publicId: "provider-abc",
      timestamp: FIXED_TS,
    },
    ENV,
  );
  assert.ok(sig);
  assert.equal(sig.publicId, "provider-abc");
  assert.equal(sig.signature, "829f501072a8e2d02154fa69b29c906248f444bd");
});

test("CLOUDINARY_UPLOAD_FOLDER personalizado se respeta", () => {
  const sig = signCloudinaryUpload(
    {
      folderSuffix: "content",
      allowedFormats: CLOUDINARY_CONTENT_FORMATS,
      maxFileSize: CLOUDINARY_IMAGE_MAX_BYTES,
      timestamp: FIXED_TS,
    },
    { ...ENV, CLOUDINARY_UPLOAD_FOLDER: "miapp" },
  );
  assert.ok(sig);
  assert.equal(sig.folder, "miapp/content");
});

test("config faltante o vacía devuelve null", () => {
  assert.equal(readCloudinaryUploadConfig({ NODE_ENV: "test" }), null);
  assert.equal(readCloudinaryUploadConfig({ ...ENV, CLOUDINARY_CLOUD_NAME: "" }), null);
  assert.equal(readCloudinaryUploadConfig({ ...ENV, CLOUDINARY_API_KEY: "   " }), null);
  assert.equal(readCloudinaryUploadConfig({ ...ENV, CLOUDINARY_API_SECRET: undefined }), null);
  assert.equal(
    signCloudinaryUpload(
      {
        folderSuffix: "content",
        allowedFormats: CLOUDINARY_CONTENT_FORMATS,
        maxFileSize: CLOUDINARY_IMAGE_MAX_BYTES,
        timestamp: FIXED_TS,
      },
      { NODE_ENV: "test", CLOUDINARY_CLOUD_NAME: "x" },
    ),
    null,
  );
});

test("folderSuffix fuera de allowlist se rechaza sin firmar", () => {
  const sig = signCloudinaryUpload(
    {
      folderSuffix: "otro" as "content",
      allowedFormats: CLOUDINARY_CONTENT_FORMATS,
      maxFileSize: CLOUDINARY_IMAGE_MAX_BYTES,
      timestamp: FIXED_TS,
    },
    ENV,
  );
  assert.equal(sig, null);
});

test("la respuesta JSON no contiene secreto ni string firmado", () => {
  const sig = signCloudinaryUpload(
    {
      folderSuffix: "content",
      allowedFormats: CLOUDINARY_CONTENT_FORMATS,
      maxFileSize: CLOUDINARY_IMAGE_MAX_BYTES,
      timestamp: FIXED_TS,
    },
    ENV,
  );
  const json = JSON.stringify(sig);
  assert.ok(!json.includes("test-secret"));
  assert.ok(!json.includes("apiSecret"));
  assert.ok(!json.includes("allowed_formats="));
  assert.ok(!json.includes("max_file_size="));
});

test("CLOUDINARY_API_SECRET solo se lee en sign-upload.ts", () => {
  const src = new URL("../../src/", import.meta.url);
  const hits: string[] = [];
  const walk = (dir: URL) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const child = new URL(entry.name, dir);
      if (entry.isDirectory()) walk(new URL(`${entry.name}/`, dir));
      else if (/\.(?:ts|tsx|js|mjs)$/.test(entry.name)) {
        if (readFileSync(child, "utf8").includes("CLOUDINARY_API_SECRET")) {
          hits.push(child.pathname.slice(src.pathname.length));
        }
      }
    }
  };
  walk(src);
  assert.deepEqual(hits, ["lib/cloudinary/sign-upload.ts"]);
});
