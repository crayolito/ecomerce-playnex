/**
 * Puerta admin (opción A): cookie firmada HMAC para `/admin` y `/admin/**`.
 * Cubre firma/verificación, 404 del sitio sin cookie, paso con cookie válida,
 * entrada secreta, fail-open con aviso estructurado y no-regresión de bordes.
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { NextRequest } from "next/server";
import { config, proxy } from "../../src/proxy.ts";
import {
  ADMIN_GATE_COOKIE_MAX_AGE_SEC,
  ADMIN_GATE_COOKIE_NAME,
  ADMIN_GATE_ENTRY_PREFIX,
  ADMIN_GATE_ENV,
  ADMIN_GATE_NOT_FOUND_PATH,
  adminGateCookieToIssue,
  adminGateEntryPath,
  isAdminAreaPath,
  isAdminGateEntryPath,
  readAdminGateSecret,
  signAdminGateCookie,
  verifyAdminGateCookie,
} from "../../src/features/admin/lib/admin-gate.ts";
import { SLUG_RE } from "../../src/lib/html/constants.ts";
import { buildReportOnlyCsp, CSP_ENFORCE_HEADER, CSP_REPORT_ONLY_HEADER } from "../../src/lib/security/csp.ts";

const SECRET = "test-admin-gate-secret-0123456789abcdef";

function assertSingleReportOnlyCsp(response: { headers: Headers }, frameAncestors: "'none'" | "'self'"): void {
  const csp = buildReportOnlyCsp({
    development: process.env.NODE_ENV === "development",
    frameAncestors,
  });
  assert.equal(response.headers.get(CSP_REPORT_ONLY_HEADER), csp.value);
  assert.equal(response.headers.get(CSP_ENFORCE_HEADER), null);
}

function assertHeadersOmitSecret(response: { headers: Headers }): void {
  for (const [name, value] of response.headers) {
    assert.equal(value.includes(SECRET), false, name);
  }
}
const OTHER_SECRET = "otro-secreto-de-prueba-0123456789abcdef";

let originalSecret: string | undefined;
let originalWarn: typeof console.warn;
let originalCspMode: string | undefined;

beforeEach(() => {
  originalSecret = process.env[ADMIN_GATE_ENV];
  originalWarn = console.warn;
  originalCspMode = process.env.CSP_MODE;
  delete process.env.CSP_MODE;
});

afterEach(() => {
  if (originalSecret === undefined) delete process.env[ADMIN_GATE_ENV];
  else process.env[ADMIN_GATE_ENV] = originalSecret;
  if (originalCspMode === undefined) delete process.env.CSP_MODE;
  else process.env.CSP_MODE = originalCspMode;
  console.warn = originalWarn;
});

function setSecret(value: string | undefined): void {
  if (value === undefined) delete process.env[ADMIN_GATE_ENV];
  else process.env[ADMIN_GATE_ENV] = value;
}

function makeRequest(
  path: string,
  init: { method?: string; cookie?: string } = {},
): NextRequest {
  const headers = new Headers();
  if (init.cookie) headers.set("cookie", init.cookie);
  return new NextRequest(new URL(path, "http://localhost"), {
    method: init.method ?? "GET",
    headers,
  });
}

function captureWarns(): string[] {
  const lines: string[] = [];
  console.warn = (...args: unknown[]) => {
    lines.push(args.map(String).join(" "));
  };
  return lines;
}

test("helper: secreto ausente/vacío se normaliza a null y presente se recorta", () => {
  assert.equal(readAdminGateSecret({}), null);
  assert.equal(readAdminGateSecret({ [ADMIN_GATE_ENV]: "" }), null);
  assert.equal(readAdminGateSecret({ [ADMIN_GATE_ENV]: "   \t " }), null);
  assert.equal(readAdminGateSecret({ [ADMIN_GATE_ENV]: `  ${SECRET}  ` }), SECRET);
});

test("helper: firma HMAC determinista, verificable y rechaza manipulación/otro secreto", () => {
  const token = signAdminGateCookie(SECRET);
  assert.match(token, /^v1\.[A-Za-z0-9_-]+$/);
  assert.equal(signAdminGateCookie(SECRET), token, "determinista");
  assert.notEqual(signAdminGateCookie(OTHER_SECRET), token, "depende del secreto");
  assert.equal(verifyAdminGateCookie(token, SECRET), true);
  assert.equal(verifyAdminGateCookie(token, OTHER_SECRET), false);
  assert.equal(verifyAdminGateCookie(`${token.slice(0, -1)}x`, SECRET), false);
  assert.equal(verifyAdminGateCookie("v2.abc", SECRET), false);
  assert.equal(verifyAdminGateCookie("basura", SECRET), false);
  assert.equal(verifyAdminGateCookie("", SECRET), false);
  assert.equal(verifyAdminGateCookie(null, SECRET), false);
  assert.equal(verifyAdminGateCookie(undefined, SECRET), false);
});

test("helper: adminGateCookieToIssue no emite sin secreto ni con cookie válida; la emite correcta si falta o es inválida", () => {
  assert.equal(adminGateCookieToIssue(null, undefined), null, "puerta apagada no emite cookie");
  const valid = signAdminGateCookie(SECRET);
  assert.equal(adminGateCookieToIssue(SECRET, valid), null, "cookie ya válida no se reemite");
  for (const current of [undefined, "", "v1.invalida", signAdminGateCookie(OTHER_SECRET)]) {
    const cookie = adminGateCookieToIssue(SECRET, current);
    assert.ok(cookie, `debe emitir cookie para current=${String(current)}`);
    assert.equal(cookie.name, ADMIN_GATE_COOKIE_NAME);
    assert.equal(verifyAdminGateCookie(cookie.value, SECRET), true);
    assert.equal(cookie.options.httpOnly, true);
    assert.equal(cookie.options.secure, true);
    assert.equal(cookie.options.sameSite, "strict");
    assert.equal(cookie.options.path, "/");
    assert.equal(cookie.options.maxAge, ADMIN_GATE_COOKIE_MAX_AGE_SEC);
  }
});

test("helper: predicados de path limitan /admin/** y la entrada secreta", () => {
  for (const path of ["/admin", "/admin/", "/admin/pedidos", "/admin/configuracion/pagos"]) {
    assert.equal(isAdminAreaPath(path), true, path);
  }
  for (const path of ["/admin-preview", "/admin-preview/home", "/adminx", "/api/admin/x", "/", "/login"]) {
    assert.equal(isAdminAreaPath(path), false, path);
  }
  assert.equal(isAdminGateEntryPath(ADMIN_GATE_ENTRY_PREFIX), true);
  assert.equal(isAdminGateEntryPath(adminGateEntryPath(SECRET)), true);
  assert.equal(isAdminGateEntryPath(`${ADMIN_GATE_ENTRY_PREFIX}x`), false);
});

test("matcher incluye /admin/** y la entrada de la puerta", () => {
  // D11 de hardening-observabilidad: el matcher pasó a un único patrón que cubre
  // páginas y API (AC-OBS-01) y excluye estáticos, imágenes y assets con extensión.
  assert.equal(config.matcher.length, 1);
  const pattern = new RegExp(`^${config.matcher[0]}$`);
  for (const path of ["/admin", "/admin/pedidos", "/_admin-gate/secreto", "/api/orders", "/login"]) {
    assert.equal(pattern.test(path), true, path);
  }
  for (const path of ["/_next/static/chunk.js", "/_next/image", "/favicon.ico", "/logo.png"]) {
    assert.equal(pattern.test(path), false, path);
  }
});

test("sin cookie en /admin/** → rewrite al mismo 404 del sitio (segmento inválido como slug)", () => {
  setSecret(SECRET);
  for (const path of ["/admin", "/admin/pedidos", "/admin/configuracion/pagos"]) {
    const response = proxy(makeRequest(path));
    assert.equal(
      response.headers.get("x-middleware-rewrite"),
      `http://localhost${ADMIN_GATE_NOT_FOUND_PATH}`,
      path,
    );
    assert.equal(response.headers.get("location"), null, `${path} no debe redirigir a /login`);
    assert.equal(response.headers.get("set-cookie"), null, `${path} no debe emitir cookie`);
    assertSingleReportOnlyCsp(response, "'none'");
    assertHeadersOmitSecret(response);
  }
  const segment = ADMIN_GATE_NOT_FOUND_PATH.slice(1);
  assert.equal(SLUG_RE.test(segment), false, "el rewrite debe caer en el notFound del sitio");
});

test("cookie válida pasa sin redirect ni rewrite (enlaces internos no cambian)", () => {
  setSecret(SECRET);
  const cookie = `${ADMIN_GATE_COOKIE_NAME}=${encodeURIComponent(signAdminGateCookie(SECRET))}`;
  for (const path of ["/admin", "/admin/pedidos"]) {
    const response = proxy(makeRequest(path, { cookie }));
    assert.equal(response.headers.get("x-middleware-next"), "1", path);
    assert.equal(response.headers.get("x-middleware-rewrite"), null, path);
    assert.equal(response.headers.get("location"), null, path);
  }
  const actionPost = proxy(makeRequest("/admin/productos", { method: "POST", cookie }));
  assert.equal(actionPost.headers.get("x-middleware-next"), "1");
  assert.equal(actionPost.headers.get("x-middleware-rewrite"), null);
});

test("cookie manipulada, de otro secreto o con versión desconocida → 404 del sitio", () => {
  setSecret(SECRET);
  const valid = signAdminGateCookie(SECRET);
  const tampered = `${valid.slice(0, -1)}${valid.endsWith("A") ? "B" : "A"}`;
  const cases = [
    `${ADMIN_GATE_COOKIE_NAME}=${tampered}`,
    `${ADMIN_GATE_COOKIE_NAME}=${signAdminGateCookie(OTHER_SECRET)}`,
    `${ADMIN_GATE_COOKIE_NAME}=v2.abc`,
    `${ADMIN_GATE_COOKIE_NAME}=`,
    "otra_cookie=1",
  ];
  for (const cookie of cases) {
    const response = proxy(makeRequest("/admin", { cookie }));
    assert.equal(
      response.headers.get("x-middleware-rewrite"),
      `http://localhost${ADMIN_GATE_NOT_FOUND_PATH}`,
      cookie,
    );
  }
});

test("variable ausente/vacía: puerta apagada (fail-open) con aviso estructurado en logs", () => {
  for (const value of [undefined, "", "   "]) {
    setSecret(value);
    const warns = captureWarns();
    const response = proxy(makeRequest("/admin/pedidos"));
    assert.equal(response.headers.get("x-middleware-next"), "1");
    assert.equal(response.headers.get("x-middleware-rewrite"), null);
    assert.equal(warns.length, 1);
    const event = JSON.parse(warns[0]) as Record<string, unknown>;
    assert.equal(event.type, "security");
    assert.equal(event.event, "admin_gate_disabled");
    assert.equal(event.reason, "secret_missing");
    assert.equal(typeof event.at, "string");
    assert.ok(!Number.isNaN(Date.parse(String(event.at))));
    assert.ok(!warns[0].includes(SECRET), "el log no debe incluir secretos");
    console.warn = originalWarn;
  }
});

test("entrada correcta: 303 a /admin + cookie HttpOnly/Secure/SameSite=Strict/Path=/ + headers", () => {
  setSecret(SECRET);
  for (const method of ["GET", "HEAD"]) {
    const response = proxy(makeRequest(adminGateEntryPath(SECRET), { method }));
    assert.equal(response.status, 303, method);
    assert.equal(response.headers.get("location"), "http://localhost/admin", method);
    assert.equal(response.headers.get("cache-control"), "no-store", method);
    assert.equal(response.headers.get("referrer-policy"), "no-referrer", method);
    assert.equal(response.headers.get("x-robots-tag"), "noindex", method);
    assertSingleReportOnlyCsp(response, "'none'");
    assertHeadersOmitSecret(response);
    const setCookie = response.headers.get("set-cookie") ?? "";
    assert.match(setCookie, new RegExp(`^${ADMIN_GATE_COOKIE_NAME}=`), method);
    assert.match(setCookie, /HttpOnly/i, method);
    assert.match(setCookie, /Secure/i, method);
    assert.match(setCookie, /SameSite=Strict/i, method);
    assert.match(setCookie, /Path=\//, method);
    const value = decodeURIComponent(setCookie.split(";")[0].slice(ADMIN_GATE_COOKIE_NAME.length + 1));
    assert.equal(verifyAdminGateCookie(value, SECRET), true, method);
  }
});

test("entrada incorrecta, incompleta o con método no permitido: 404 del sitio sin cookie", () => {
  setSecret(SECRET);
  const paths = [
    ADMIN_GATE_ENTRY_PREFIX,
    `${ADMIN_GATE_ENTRY_PREFIX}/`,
    `${ADMIN_GATE_ENTRY_PREFIX}/secreto-incorrecto`,
    `${ADMIN_GATE_ENTRY_PREFIX}/${SECRET}/extra`,
  ];
  for (const path of paths) {
    const response = proxy(makeRequest(path));
    assert.equal(
      response.headers.get("x-middleware-rewrite"),
      `http://localhost${ADMIN_GATE_NOT_FOUND_PATH}`,
      path,
    );
    assert.equal(response.headers.get("set-cookie"), null, path);
    assert.equal(response.headers.get("location"), null, path);
    assertSingleReportOnlyCsp(response, "'none'");
    assertHeadersOmitSecret(response);
  }
  const post = proxy(makeRequest(adminGateEntryPath(SECRET), { method: "POST" }));
  assert.equal(post.headers.get("x-middleware-rewrite"), `http://localhost${ADMIN_GATE_NOT_FOUND_PATH}`);
  assert.equal(post.headers.get("set-cookie"), null);
  assert.equal(post.headers.get("location"), null);
});

test("con la puerta apagada la ruta de entrada no entrega cookie ni se toca", () => {
  setSecret(undefined);
  captureWarns();
  const response = proxy(makeRequest(adminGateEntryPath(SECRET)));
  assert.equal(response.headers.get("set-cookie"), null);
  assert.equal(response.headers.get("location"), null);
  assert.equal(response.headers.get("x-middleware-rewrite"), null);
  console.warn = originalWarn;
});

test("no se afectan ticks, webhooks, API admin, admin-preview ni páginas públicas", () => {
  setSecret(SECRET);
  for (const path of [
    "/api/cron/pagos-tick",
    "/api/internal/jobs/email-tick",
    "/api/webhooks/centralone",
    "/api/webhooks/hexz",
    "/api/webhooks/binance-pay",
    "/api/admin/payment-config/qr/preview",
    "/login",
    "/register",
  ]) {
    const response = proxy(makeRequest(path));
    assert.equal(response.headers.get("x-middleware-rewrite"), null, path);
    assert.equal(response.headers.get("x-middleware-next"), "1", path);
    assert.equal(response.headers.get("set-cookie"), null, path);
    assert.equal(response.headers.get("location"), null, path);
  }
  const preview = proxy(makeRequest("/admin-preview/home"));
  assert.equal(preview.headers.get("x-middleware-rewrite"), null);
  assert.equal(preview.headers.get("cache-control"), "no-store");
  assert.equal(preview.headers.get("referrer-policy"), "no-referrer");
  assert.equal(preview.headers.get("x-robots-tag"), "noindex");
  assertSingleReportOnlyCsp(preview, "'self'");
  assertHeadersOmitSecret(preview);
  assert.equal(preview.headers.get("set-cookie"), null);
  const storefront = proxy(makeRequest("/catalogo"));
  assert.equal(storefront.headers.get("cache-control"), "no-store");
  assert.equal(storefront.headers.get("referrer-policy"), "no-referrer");
  assert.equal(storefront.headers.get("x-middleware-rewrite"), null);
});
