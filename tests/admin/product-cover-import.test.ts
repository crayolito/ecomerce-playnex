/**
 * S4/S5/S7 — portada de producto: descarga segura SSRF-safe, subida servidor a
 * Cloudinary con firma HMAC, comando de importación auditado y UI de portada
 * (subida de archivo, URL https con vista previa, creación y reemplazo).
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { uploadImageBufferToCloudinary } from "../../src/lib/cloudinary/upload-server.ts";
import {
  downloadSafeImage,
  isBlockedIp,
  parseSafeImageUrl,
  sniffImageFormat,
  type OpenedImageResponse,
  type ResolvedAddress,
} from "../../src/lib/net/safe-image-fetch.ts";
import { catalogCommands } from "../../src/features/admin/data/catalog-admin-commands.ts";
import { productCoverImportSchema } from "../../src/features/admin/data/catalog-schemas.ts";
import { runAdminAction, type AdminDeps } from "../../src/features/admin/data/admin-mutation.ts";
import { PRODUCT_NOT_FOUND } from "../../src/lib/errors/codes.ts";
import { BusinessError } from "../../src/lib/errors/problem.ts";
import type { SessionDTO } from "../../src/lib/session/types.ts";

const DRAWER = readFileSync("src/features/admin/components/admin-product-drawer.tsx", "utf8");
const COMMANDS = readFileSync("src/features/admin/data/catalog-admin-commands.ts", "utf8");
const SCHEMAS = readFileSync("src/features/admin/data/catalog-schemas.ts", "utf8");

const PUBLIC_IP: ResolvedAddress[] = [{ address: "93.184.216.34", family: 4 }];
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x00]);
const WEBP = Buffer.concat([Buffer.from("RIFF"), Buffer.from([0x24, 0x00, 0x00, 0x00]), Buffer.from("WEBP")]);
const AVIF = Buffer.concat([
  Buffer.from([0x00, 0x00, 0x00, 0x1c]),
  Buffer.from("ftypavif"),
  Buffer.from([0x00, 0x00, 0x00, 0x00]),
]);

function mockResponse(options: {
  statusCode?: number;
  headers?: Record<string, string>;
  chunks?: Buffer[];
  onDestroy?: () => void;
}): OpenedImageResponse {
  return {
    statusCode: options.statusCode ?? 200,
    headers: options.headers ?? { "content-type": "image/jpeg" },
    body: (async function* () {
      for (const chunk of options.chunks ?? [JPEG]) yield chunk;
    })(),
    destroy: options.onDestroy,
  };
}

async function expectCode(
  promise: Promise<unknown>,
  code: string,
): Promise<void> {
  await assert.rejects(promise, (error: unknown) => {
    assert.equal((error as { code?: string }).code, code);
    return true;
  });
}

test("S4 DNS/IP: bloquea loopback, privadas, link-local, metadata y rangos reservados", () => {
  for (const ip of [
    "127.0.0.1",
    "10.0.0.1",
    "172.16.0.1",
    "172.31.255.255",
    "192.168.1.1",
    "169.254.169.254",
    "100.64.0.1",
    "0.0.0.0",
    "198.18.0.1",
    "203.0.113.10",
    "224.0.0.1",
    "255.255.255.255",
    "::1",
    "::",
    "fe80::1",
    "fec0::1",
    "fc00::1",
    "fd12:3456::1",
    "ff02::1",
    "::ffff:127.0.0.1",
    "::ffff:169.254.169.254",
    "2001:db8::1",
    "64:ff9b::7f00:1",
    "not-an-ip",
  ]) {
    assert.equal(isBlockedIp(ip), true, ip);
  }
  for (const ip of ["8.8.8.8", "93.184.216.34", "2606:4700:4700::1111"]) {
    assert.equal(isBlockedIp(ip), false, ip);
  }
});

test("S4 URL: solo https sin credenciales ni espacios; host bloqueado falla", () => {
  assert.equal(parseSafeImageUrl("https://example.com/a.jpg").hostname, "example.com");
  for (const bad of [
    "http://example.com/a.jpg",
    "https://user:pass@example.com/a.jpg",
    "https://user@example.com/a.jpg",
    "https://example.com/a b.jpg",
    "ftp://example.com/a.jpg",
    "no-es-url",
  ]) {
    assert.throws(() => parseSafeImageUrl(bad), (error: unknown) => (error as { code?: string }).code === "VALIDATION_FAILED");
  }
  for (const blocked of [
    "https://localhost/a.jpg",
    "https://foo.localhost/a.jpg",
    "https://intranet.local/a.jpg",
    "https://metadata.internal/a.jpg",
    "https://127.0.0.1/a.jpg",
    "https://169.254.169.254/latest/meta-data/",
    "https://[::1]/a.jpg",
    "https://[fe80::1]/a.jpg",
  ]) {
    assert.throws(() => parseSafeImageUrl(blocked), (error: unknown) => (error as { code?: string }).code === "IMAGE_DOWNLOAD_FAILED");
  }
});

test("S4 descarga: acepta https público con magic bytes válidos y devuelve buffer/formato", async () => {
  for (const [buffer, contentType, format] of [
    [JPEG, "image/jpeg", "jpeg"],
    [PNG, "image/png", "png"],
    [WEBP, "image/webp", "webp"],
    [AVIF, "image/avif", "avif"],
  ] as const) {
    let usedLookup: ResolvedAddress[] | null = null;
    let seenTimeout: number | null = null;
    const result = await downloadSafeImage("https://cdn.example.com/cover", {
      lookup: async () => PUBLIC_IP,
      timeoutMs: 1234,
      open: async ({ lookup, timeoutMs }) => {
        seenTimeout = timeoutMs;
        usedLookup = await lookup("cdn.example.com", { all: true });
        return mockResponse({ headers: { "content-type": contentType }, chunks: [buffer] });
      },
    });
    assert.equal(result.format, format);
    assert.equal(result.contentType, contentType);
    assert.deepEqual(result.buffer, buffer);
    assert.deepEqual(usedLookup, PUBLIC_IP);
    assert.ok(
      seenTimeout !== null && seenTimeout > 0 && seenTimeout <= 1234,
      `timeout restante: ${seenTimeout}ms`,
    );
  }
});

test("S4 descarga: rechaza DNS privado (cualquier dirección) y errores de red/timeout/redirect/status", async () => {
  let openCalled = false;
  await expectCode(
    downloadSafeImage("https://mixed.example.com/a.jpg", {
      lookup: async () => [
        { address: "93.184.216.34", family: 4 },
        { address: "10.0.0.10", family: 4 },
      ],
      open: async () => {
        openCalled = true;
        return mockResponse({});
      },
    }),
    "IMAGE_DOWNLOAD_FAILED",
  );
  assert.equal(openCalled, false, "no debe abrir conexión si alguna IP resuelta es privada");

  await expectCode(
    downloadSafeImage("https://fail-dns.example.com/a.jpg", {
      lookup: async () => {
        throw new Error("ENOTFOUND");
      },
    }),
    "IMAGE_DOWNLOAD_FAILED",
  );

  await expectCode(
    downloadSafeImage("https://example.com/a.jpg", {
      lookup: async () => PUBLIC_IP,
      open: async () => {
        throw Object.assign(new Error("timeout"), { code: "ETIMEDOUT" });
      },
    }),
    "IMAGE_DOWNLOAD_FAILED",
  );

  let destroyedRedirect = false;
  await expectCode(
    downloadSafeImage("https://example.com/redirect", {
      lookup: async () => PUBLIC_IP,
      open: async () =>
        mockResponse({
          statusCode: 302,
          headers: { location: "http://127.0.0.1/", "content-type": "image/jpeg" },
          onDestroy: () => {
            destroyedRedirect = true;
          },
        }),
    }),
    "IMAGE_DOWNLOAD_FAILED",
  );
  assert.equal(destroyedRedirect, true, "un redirect no se sigue y se destruye la respuesta");

  await expectCode(
    downloadSafeImage("https://example.com/404", {
      lookup: async () => PUBLIC_IP,
      open: async () => mockResponse({ statusCode: 404 }),
    }),
    "IMAGE_DOWNLOAD_FAILED",
  );
});

test("S4 descarga: una resolución DNS pendiente respeta el timeout configurado", async () => {
  let guard: ReturnType<typeof setTimeout> | undefined;
  const timedDownload = Promise.race([
    downloadSafeImage("https://slow-dns.example.com/a.jpg", {
      lookup: async () => new Promise<ResolvedAddress[]>(() => {}),
      timeoutMs: 5,
    }),
    new Promise<never>((_, reject) => {
      guard = setTimeout(() => reject(new Error("test guard expired")), 250);
    }),
  ]);
  try {
    await expectCode(timedDownload, "IMAGE_DOWNLOAD_FAILED");
  } finally {
    if (guard !== undefined) clearTimeout(guard);
  }
});

test("S4 descarga: DNS y conexión comparten el mismo presupuesto de timeout", async () => {
  let openTimeoutMs = 0;
  await downloadSafeImage("https://example.com/a.jpg", {
    timeoutMs: 1_000,
    lookup: async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
      return PUBLIC_IP;
    },
    open: async ({ timeoutMs }) => {
      openTimeoutMs = timeoutMs;
      return mockResponse({});
    },
  });
  assert.ok(openTimeoutMs > 0 && openTimeoutMs < 1_000, `timeout restante: ${openTimeoutMs}ms`);
});

test("S4 descarga: valida content-type, content-length, streaming y magic bytes", async () => {
  await expectCode(
    downloadSafeImage("https://example.com/a.jpg", {
      lookup: async () => PUBLIC_IP,
      open: async () => mockResponse({ headers: { "content-type": "text/html" } }),
    }),
    "IMAGE_TYPE_NOT_ALLOWED",
  );

  let destroyedByLength = false;
  await expectCode(
    downloadSafeImage("https://example.com/a.jpg", {
      lookup: async () => PUBLIC_IP,
      maxBytes: 100,
      open: async () =>
        mockResponse({
          headers: { "content-type": "image/jpeg", "content-length": "101" },
          onDestroy: () => {
            destroyedByLength = true;
          },
        }),
    }),
    "IMAGE_TOO_LARGE",
  );
  assert.equal(destroyedByLength, true);

  await expectCode(
    downloadSafeImage("https://example.com/a.jpg", {
      lookup: async () => PUBLIC_IP,
      maxBytes: 10,
      open: async () =>
        mockResponse({
          headers: { "content-type": "image/jpeg" },
          chunks: [Buffer.from([0xff, 0xd8, 0xff]), Buffer.from([0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08, 0x09])],
        }),
    }),
    "IMAGE_TOO_LARGE",
  );

  await expectCode(
    downloadSafeImage("https://example.com/fake.jpg", {
      lookup: async () => PUBLIC_IP,
      open: async () =>
        mockResponse({
          headers: { "content-type": "image/jpeg" },
          chunks: [Buffer.from("no es una imagen")],
        }),
    }),
    "IMAGE_TYPE_NOT_ALLOWED",
  );

  await expectCode(
    downloadSafeImage("https://example.com/empty.jpg", {
      lookup: async () => PUBLIC_IP,
      open: async () => mockResponse({ chunks: [] }),
    }),
    "IMAGE_DOWNLOAD_FAILED",
  );

  assert.equal(sniffImageFormat(JPEG), "jpeg");
  assert.equal(sniffImageFormat(PNG), "png");
  assert.equal(sniffImageFormat(WEBP), "webp");
  assert.equal(sniffImageFormat(AVIF), "avif");
  assert.equal(sniffImageFormat(Buffer.from("texto")), null);
});

test("S4 subida servidor→Cloudinary: firma HMAC propia, multipart válido y respuesta estricta", async () => {
  const env = {
    CLOUDINARY_CLOUD_NAME: "demo",
    CLOUDINARY_API_KEY: "api-key",
    CLOUDINARY_API_SECRET: "api-secret",
  };
  const captured: { url?: string; body?: FormData } = {};
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    captured.url = String(input);
    captured.body = init?.body as FormData;
    assert.ok(init?.signal instanceof AbortSignal);
    const requestedPublicId = captured.body.get("public_id");
    return new Response(
      JSON.stringify({
        secure_url: "https://res.cloudinary.com/demo/image/upload/v42/playnexstore/products/cover.jpg",
        public_id: typeof requestedPublicId === "string"
          ? `playnexstore/products/${requestedPublicId}`
          : "playnexstore/products/cover",
        version: 42,
        width: 800,
        height: 600,
        format: "jpg",
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  }) as typeof fetch;

  const uploaded = await uploadImageBufferToCloudinary(
    { buffer: JPEG, contentType: "image/jpeg", format: "jpeg" },
    { fetchImpl, env },
  );
  assert.equal(captured.url, "https://api.cloudinary.com/v1_1/demo/image/upload");
  assert.ok(captured.body);
  assert.equal(captured.body.get("api_key"), "api-key");
  assert.equal(captured.body.get("folder"), "playnexstore/products");
  assert.equal(captured.body.get("public_id"), null, "el upload manual conserva el ID asignado por Cloudinary");
  assert.equal(captured.body.get("allowed_formats"), "jpg,jpeg,png,webp,avif");
  assert.equal(captured.body.get("max_file_size"), "5242880");
  assert.match(String(captured.body.get("signature")), /^[0-9a-f]{40}$/);
  assert.equal(uploaded.publicId, "playnexstore/products/cover");
  assert.equal(uploaded.version, 42);
  assert.equal(uploaded.width, 800);
  assert.equal(uploaded.height, 600);
  assert.equal(uploaded.format, "jpg");

  const deterministic = await uploadImageBufferToCloudinary(
    { buffer: JPEG, contentType: "image/jpeg", format: "jpeg", publicId: "provider-abc" },
    { fetchImpl, env },
  );
  assert.equal(captured.body.get("public_id"), "provider-abc");
  assert.equal(deterministic.publicId, "playnexstore/products/provider-abc");

  await expectCode(
    uploadImageBufferToCloudinary({ buffer: JPEG, contentType: "image/jpeg", format: "jpeg" }, { fetchImpl, env: {} }),
    "IMAGE_UPLOAD_NOT_CONFIGURED",
  );

  const badUrlFetch = (async () =>
    new Response(
      JSON.stringify({
        secure_url: "http://res.cloudinary.com/demo/x.jpg",
        public_id: "playnexstore/products/x",
      }),
      { status: 200 },
    )) as typeof fetch;
  await expectCode(
    uploadImageBufferToCloudinary(
      { buffer: JPEG, contentType: "image/jpeg", format: "jpeg" },
      { fetchImpl: badUrlFetch, env },
    ),
    "IMAGE_DOWNLOAD_FAILED",
  );

  const failingFetch = (async () => {
    throw new Error("network");
  }) as typeof fetch;
  await expectCode(
    uploadImageBufferToCloudinary(
      { buffer: JPEG, contentType: "image/jpeg", format: "jpeg" },
      { fetchImpl: failingFetch, env },
    ),
    "IMAGE_DOWNLOAD_FAILED",
  );

  const hangingFetch = ((_input: RequestInfo | URL, init?: RequestInit) =>
    new Promise((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
    })) as typeof fetch;
  await expectCode(
    uploadImageBufferToCloudinary(
      { buffer: JPEG, contentType: "image/jpeg", format: "jpeg" },
      { fetchImpl: hangingFetch, env, timeoutMs: 5 },
    ),
    "IMAGE_DOWNLOAD_FAILED",
  );
});

test("S4/S5 comando importProductCoverFromUrl: schema, authz, red fuera de TX y auditoría", async () => {
  assert.equal(productCoverImportSchema.safeParse({ url: "https://example.com/a.jpg" }).success, true);
  assert.equal(
    productCoverImportSchema.safeParse({ url: "https://example.com/a.jpg", productId: randomUUID() }).success,
    true,
  );
  for (const bad of [
    { url: "http://example.com/a.jpg" },
    { url: "https://example.com/a b.jpg" },
    { url: "https://user:pass@example.com/a.jpg" },
    { url: "https://example.com/a.jpg", extra: true },
    {},
  ]) {
    assert.equal(productCoverImportSchema.safeParse(bad).success, false, JSON.stringify(bad));
  }
  assert.match(SCHEMAS, /productCoverImportSchema/);

  assert.match(COMMANDS, /importProductCoverFromUrl/);
  assert.match(COMMANDS, /runAdminAction\(deps/);
  assert.match(COMMANDS, /action: "catalog\.product\.cover\.import"/);
  assert.match(COMMANDS, /downloadSafeImage\(parsed\.data\.url/);
  assert.match(COMMANDS, /uploadImageBufferToCloudinary\(/);
  assert.match(COMMANDS, /ops\.setProductCover\(client/);

  const noDbPool = {
    connect: async () => {
      throw new Error("no debe abrir conexión");
    },
    query: async () => {
      throw new Error("no debe consultar BD");
    },
  } as unknown as AdminDeps["pool"];
  const makeDeps = (session: SessionDTO | null): AdminDeps => ({
    getSession: async () => session,
    getIp: async () => "203.0.113.7",
    pool: noDbPool,
    invalidate: () => assert.fail("no debe invalidar caché"),
    securitySink: () => {},
  });

  const forbidden = await catalogCommands(makeDeps({ userId: "u1", role: "customer" })).importProductCoverFromUrl({
    url: "https://example.com/a.jpg",
  });
  assert.equal(forbidden.ok, false);
  assert.equal((forbidden as { ok: false; error: { code: string } }).error.code, "FORBIDDEN");

  const adminId = randomUUID();
  const invalidHttp = await catalogCommands(makeDeps({ userId: adminId, role: "admin" })).importProductCoverFromUrl({
    url: "http://example.com/a.jpg",
  });
  assert.equal((invalidHttp as { ok: false; error: { code: string; fields?: Record<string, string[]> } }).error.code, "VALIDATION_FAILED");
  assert.ok((invalidHttp as { error: { fields?: Record<string, string[]> } }).error.fields?.url);
});

test("S5 runAdminAction con mutate: conserva error de dominio, rollback y sin audit", async () => {
  const queries: string[] = [];
  const client = {
    query: async (sql: string) => {
      queries.push(sql);
      return { rows: [], rowCount: 0 };
    },
    release: () => {},
  };
  const deps: AdminDeps = {
    getSession: async () => ({ userId: randomUUID(), role: "admin" }),
    getIp: async () => "203.0.113.7",
    pool: {
      connect: async () => client,
      query: async () => ({ rows: [], rowCount: 0 }),
    } as unknown as AdminDeps["pool"],
    invalidate: () => {},
    securitySink: () => {},
  };
  const result = await runAdminAction(deps, {
    action: "catalog.product.cover.import",
    entityType: "product",
    run: async () => ({ data: null, after: { imported: true } }),
    mutate: async () => {
      throw new BusinessError(PRODUCT_NOT_FOUND);
    },
  });
  assert.equal(result.ok, false);
  assert.equal((result as { ok: false; error: { code: string } }).error.code, PRODUCT_NOT_FOUND);
  assert.equal(queries.some((sql) => sql.includes("INSERT INTO audit_log")), false);
  assert.equal(queries.some((sql) => sql === "ROLLBACK"), true);
});

test("S1 UI drawer: imágenes de proveedor cuadradas con portada elegible; si no hay, una imagen propia cuadrada", () => {
  // La imagen propia del producto usa las actions existentes (subida firmada, import por URL, guardado).
  assert.match(DRAWER, /signProductCoverUploadAction/);
  assert.match(DRAWER, /importProductCoverFromUrlAction/);
  assert.match(DRAWER, /setProductCoverAction/);
  assert.match(DRAWER, /Subir imagen/);
  assert.match(DRAWER, /Guardar imagen/);
  assert.match(DRAWER, /Importar URL/);
  assert.match(DRAWER, /type="file"/);
  assert.match(DRAWER, /type="url"/);
  assert.match(DRAWER, /accept=\{COVER_ACCEPT\}/);
  assert.match(DRAWER, /isPreviewableHttpsUrl/);
  assert.match(DRAWER, /CLOUDINARY_IMAGE_MAX_BYTES/);
  assert.match(DRAWER, /pendingCoverPublicId/);
  assert.match(DRAWER, /cloudName/);
  assert.match(DRAWER, /Imagen del producto/);
  assert.match(DRAWER, /data-testid="admin-product-image-preview"/);
  assert.match(DRAWER, /alt="Imagen del producto"/);
  assert.match(DRAWER, /aspect-square/);

  // S1: si el producto trae imágenes de proveedor, se listan todas (cuadradas) y se elige portada.
  assert.match(DRAWER, /listProductProviderImagesAction/);
  assert.match(DRAWER, /selectProductProviderImageAction/);
  assert.match(DRAWER, /providerImageCoverLabel/);
  assert.match(DRAWER, /hasProviderImages \?/);
  assert.match(DRAWER, /Imágenes del proveedor/);
  assert.match(DRAWER, /data-testid="admin-provider-images-grid"/);
  assert.match(DRAWER, /data-testid="admin-provider-image-preview"/);
  assert.match(DRAWER, /aspect-square/);
  assert.match(DRAWER, /Portada del producto entre las imágenes del proveedor/);
  assert.match(DRAWER, /selectProviderCover\(image\.id\)/);
  assert.match(DRAWER, /isEffectiveCover/);
  assert.match(DRAWER, /providerCoverNotice/);

  // La portada de categoría conserva 4:5 y se elige entre las categorías asignadas.
  assert.match(DRAWER, /aspect-\[4\/5\]/);
  assert.match(DRAWER, /Categoría de portada/);
  assert.match(DRAWER, /coverCategoryId/);
  assert.match(DRAWER, /categoryIds/);
  assert.match(DRAWER, /data-testid="admin-product-cover-preview"/);
  assert.match(DRAWER, /alt="Portada del producto"/);
  assert.match(DRAWER, /category\.imageUrl/);
  assert.match(DRAWER, /label="Descripción"/);
});
