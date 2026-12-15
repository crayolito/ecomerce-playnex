/**
 * AC-R6-1/2/3 — 404 HTTP real de /pedido/[token] y headers noindex/no-referrer.
 * El test HTTP corre contra un servidor Next real cuando `PEDIDO_HTTP_BASE_URL`
 * está definido (verify); sin servidor valida la estructura de la página.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const read = (relativePath: string) => readFileSync(join(root, relativePath), "utf8");
const baseUrl = process.env.PEDIDO_HTTP_BASE_URL;

/**
 * Next 16 responde HTTP 404 real con la UI de not-found serializada en el
 * payload RSC (atributos escapados) en lugar de HTML plano; aceptamos ambas.
 */
const containsOrderNotFoundUi = (body: string) =>
  body.includes('data-testid="order-not-found"') ||
  body.includes('data-testid\\":\\"order-not-found');

test("validación de token ocurre antes de cualquier boundary <Suspense>", () => {
  const source = read("src/app/(shop)/pedido/[token]/page.tsx");
  const pageStart = source.indexOf("export default async function PedidoPage");
  const returnIndex = source.indexOf("return (", pageStart);
  const notFoundIndex = source.indexOf("notFound()", pageStart);
  const suspenseIndex = source.indexOf("<Suspense", pageStart);
  assert.ok(pageStart > 0);
  assert.ok(notFoundIndex > pageStart && notFoundIndex < returnIndex);
  assert.ok(suspenseIndex === -1 || notFoundIndex < suspenseIndex);
  assert.equal(
    source.slice(pageStart, returnIndex).includes("<Suspense"),
    false,
    "no hay Suspense antes de validar el token",
  );
});

test(
  "token inválido devuelve HTTP 404 real",
  { skip: !baseUrl },
  async () => {
    const res = await fetch(`${baseUrl}/pedido/token-inexistente-${Date.now()}`, {
      redirect: "manual",
    });
    assert.equal(res.status, 404);
    const html = await res.text();
    assert.equal(containsOrderNotFoundUi(html), true);
  },
);

test(
  "token válido devuelve HTTP 200",
  { skip: !baseUrl || !process.env.PEDIDO_HTTP_VALID_TOKEN },
  async () => {
    const res = await fetch(
      `${baseUrl}/pedido/${process.env.PEDIDO_HTTP_VALID_TOKEN}`,
      { redirect: "manual" },
    );
    assert.equal(res.status, 200);
  },
);

test(
  "404 de pedido conserva UI order-not-found",
  { skip: !baseUrl },
  async () => {
    const res = await fetch(`${baseUrl}/pedido/no-existe`, { redirect: "manual" });
    assert.equal(res.status, 404);
    assert.match(await res.text(), /Pedido no encontrado/);
  },
);

test(
  "200 y 404 de pedido llevan X-Robots-Tag noindex y no-referrer",
  { skip: !baseUrl },
  async () => {
    const notFound = await fetch(`${baseUrl}/pedido/no-existe`, { redirect: "manual" });
    assert.equal(notFound.status, 404);
    assert.equal(notFound.headers.get("x-robots-tag"), "noindex");
    assert.equal(notFound.headers.get("referrer-policy"), "no-referrer");
    assert.equal(notFound.headers.get("cache-control"), "no-store");
    if (process.env.PEDIDO_HTTP_VALID_TOKEN) {
      const ok = await fetch(
        `${baseUrl}/pedido/${process.env.PEDIDO_HTTP_VALID_TOKEN}`,
        { redirect: "manual" },
      );
      assert.equal(ok.status, 200);
      assert.equal(ok.headers.get("x-robots-tag"), "noindex");
      assert.equal(ok.headers.get("referrer-policy"), "no-referrer");
    }
  },
);

test(
  "QR lleva no-store no-referrer noindex",
  { skip: !baseUrl || !process.env.PEDIDO_HTTP_VALID_TOKEN },
  async () => {
    const res = await fetch(
      `${baseUrl}/checkout/pago/${process.env.PEDIDO_HTTP_VALID_TOKEN}/qr`,
      { redirect: "manual" },
    );
    assert.equal(res.headers.get("cache-control"), "no-store");
    assert.equal(res.headers.get("referrer-policy"), "no-referrer");
    assert.equal(res.headers.get("x-robots-tag"), "noindex");
  },
);

test(
  "tokens inválidos distintos tienen 404 uniforme",
  { skip: !baseUrl },
  async () => {
    const tokens = ["x", "inválido con espacios", "a".repeat(255)];
    const results = [];
    for (const token of tokens) {
      const res = await fetch(`${baseUrl}/pedido/${encodeURIComponent(token)}`, {
        redirect: "manual",
      });
      const html = await res.text();
      results.push({
        status: res.status,
        robots: res.headers.get("x-robots-tag"),
        referrer: res.headers.get("referrer-policy"),
        hasUi: containsOrderNotFoundUi(html),
        leaks: html.includes("@"),
      });
    }
    for (const result of results) {
      assert.deepEqual(result, results[0]);
    }
    assert.equal(results[0].status, 404);
    assert.equal(results[0].hasUi, true);
    assert.equal(results[0].robots, "noindex");
    assert.equal(results[0].referrer, "no-referrer");
  },
);
