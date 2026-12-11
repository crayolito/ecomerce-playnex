/**
 * Probe de ZonaMovie — garantías del script: lista blanca de sólo GET,
 * 429/Retry-After, throttle y reporte sin cabeceras ni secretos.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  assertAllowedRequest,
  buildUrl,
  findFirstLineId,
  MIN_INTERVAL_MS,
  parseRetryAfterMs,
  probeRequest,
  ProbeRefused,
  renderMarkdown,
} from "../../scripts/zonamovie-probe.mjs";

const API_KEY = "ak_test_probe_key_do_not_leak";
const BASE = "https://zone593.com:2096/api/v1/public";

test("lista blanca: sólo GET a las rutas documentadas", () => {
  assert.doesNotThrow(() => assertAllowedRequest("GET", "/me"));
  assert.doesNotThrow(() => assertAllowedRequest("GET", "/plans"));
  assert.doesNotThrow(() => assertAllowedRequest("GET", "/credits"));
  assert.doesNotThrow(() => assertAllowedRequest("GET", "/lines", { page: 1, per_page: 5 }));
  assert.doesNotThrow(() => assertAllowedRequest("GET", "/lines/123", { credentials: "false" }));
  assert.doesNotThrow(() => assertAllowedRequest("GET", "/lines/123"));
});

test("lista blanca: POST/PATCH/DELETE y rutas de gasto quedan fuera", () => {
  for (const method of ["POST", "PATCH", "PUT", "DELETE"]) {
    assert.throws(() => assertAllowedRequest(method, "/lines"), ProbeRefused);
  }
  assert.throws(() => assertAllowedRequest("GET", "/lines/1/renew"), ProbeRefused);
  assert.throws(() => assertAllowedRequest("GET", "/lines/1/convert"), ProbeRefused);
  assert.throws(() => assertAllowedRequest("GET", "/orders"), ProbeRefused);
  assert.throws(() => assertAllowedRequest("GET", "/lines", { page: 1, owner_id: "u1" }), ProbeRefused);
});

test("probeRequest: siempre GET, clave en cabecera y nunca en la URL", async () => {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    calls.push({ url: String(input), init: init ?? {} });
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  };
  const result = await probeRequest({
    baseUrl: BASE,
    apiKey: API_KEY,
    path: "/plans",
    fetchImpl,
    sleep: async () => {},
  });
  assert.equal(result.status, 200);
  assert.equal(calls.length, 1);
  const call = calls.at(0);
  assert.ok(call);
  assert.equal(call.init.method, "GET");
  assert.equal(call.init.body, undefined);
  assert.equal(call.url.includes(API_KEY), false);
  assert.equal(new Headers(call.init.headers).get("X-API-Key"), API_KEY);
});

test("probeRequest: una ruta no listada no llega a la red", async () => {
  let called = false;
  await assert.rejects(
    () =>
      probeRequest({
        baseUrl: BASE,
        apiKey: API_KEY,
        path: "/lines/1/renew",
        fetchImpl: async () => {
          called = true;
          return new Response("{}", { status: 200 });
        },
        sleep: async () => {},
      }),
    ProbeRefused,
  );
  assert.equal(called, false);
});

test("probeRequest: 429 respeta Retry-After y reintenta la misma ruta", async () => {
  const waits: number[] = [];
  let attempt = 0;
  const result = await probeRequest({
    baseUrl: BASE,
    apiKey: API_KEY,
    path: "/credits",
    fetchImpl: async () => {
      attempt += 1;
      return attempt === 1
        ? new Response("{}", { status: 429, headers: { "retry-after": "2" } })
        : new Response(JSON.stringify({ ok: true }), { status: 200 });
    },
    sleep: async (ms) => {
      waits.push(ms);
    },
  });
  assert.equal(result.status, 200);
  assert.equal(attempt, 2);
  assert.ok(waits.includes(2000), `esperas: ${waits.join(",")}`);
});

test("probeRequest: throttle de al menos 1 s entre inicios", async () => {
  const waits: number[] = [];
  let clock = 1000;
  const fetchImpl = async () => new Response("{}", { status: 200 });
  const lastStartedAt = { value: 0 };
  const run = () =>
    probeRequest({
      baseUrl: BASE,
      apiKey: API_KEY,
      path: "/me",
      fetchImpl,
      now: () => clock,
      sleep: async (ms) => {
        waits.push(ms);
        clock += ms;
      },
      lastStartedAt,
    });
  await run();
  assert.equal(waits.length, 0); // primera llamada: nada corrió antes
  clock += 10; // el request tardó 10 ms
  await run();
  assert.equal(waits.at(-1), MIN_INTERVAL_MS - 10);
});

test("probeRequest: respuesta no JSON no se publica cruda", async () => {
  const result = await probeRequest({
    baseUrl: BASE,
    apiKey: API_KEY,
    path: "/me",
    fetchImpl: async () => new Response("<html>error</html>", { status: 200 }),
    sleep: async () => {},
  });
  assert.equal(result.status, 200);
  assert.equal(result.json, null);
  assert.match(result.note ?? "", /no JSON/);
});

test("renderMarkdown: conserva estructura y paginación, sin cabeceras ni secretos", () => {
  const markdown = renderMarkdown({
    generatedAt: "2026-12-10T00:00:00.000Z",
    baseUrl: BASE,
    results: [
      {
        label: "GET /lines (muestra)",
        method: "GET",
        path: "/lines",
        status: 200,
        json: {
          data: [{ id: 1, username: "u_real", password: "p_real", server: "s.tv:1" }],
          meta: { page: 1, per_page: 5, total: 1 },
          links: { next: `${BASE}/lines?page=2` },
        },
        note: null,
      },
    ],
  });
  assert.match(markdown, /GET \/lines \(muestra\)/);
  assert.match(markdown, /"per_page": 5/);
  assert.match(markdown, /<redacted:str>/);
  assert.equal(markdown.includes("u_real"), false);
  assert.equal(markdown.includes("p_real"), false);
  assert.equal(markdown.includes("s.tv:1"), false);
  // Nunca se imprimen cabeceras de request/response.
  assert.equal(/x-api-key|authorization|cookie/i.test(markdown), false);
});

test("parseRetryAfterMs: segundos y fecha HTTP", () => {
  assert.equal(parseRetryAfterMs("3"), 3000);
  assert.equal(parseRetryAfterMs(null), null);
  assert.equal(parseRetryAfterMs("basura"), null);
  assert.equal(
    parseRetryAfterMs("Thu, 10 Dec 2026 18:00:05 GMT", Date.parse("Thu, 10 Dec 2026 18:00:00 GMT")),
    5000,
  );
});

test("findFirstLineId: tolera lista directa, data, lines e items", () => {
  assert.equal(findFirstLineId([{ id: 9 }]), "9");
  assert.equal(findFirstLineId({ data: [{ id: 7 }] }), "7");
  assert.equal(findFirstLineId({ lines: [{ id: 5 }] }), "5");
  assert.equal(findFirstLineId({ items: [{ id: 3 }] }), "3");
  assert.equal(findFirstLineId({ data: [] }), null);
  assert.equal(findFirstLineId(null), null);
});

test("buildUrl: nunca expone la clave", () => {
  const url = buildUrl(`${BASE}/`, "/lines", { page: 1, per_page: 5 });
  assert.equal(url, `${BASE}/lines?page=1&per_page=5`);
  assert.equal(url.includes(API_KEY), false);
});
