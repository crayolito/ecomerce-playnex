import assert from "node:assert/strict";
import { test } from "node:test";
import {
  MAX_REQUESTS,
  assertReadOnly,
  authCandidates,
  createThrottle,
  maskBody,
  maskSecrets,
  readConfig,
  readWhitelist,
  runProbe,
} from "../../scripts/vemper-probe.mjs";

const API_KEY = "vpg_livekey_0123456789abcdef";
const SECRET_KEY = "a".repeat(64);
const BASE = "https://api.vemper.example/api/v2";

type Recorded = { url: string; init: RequestInit };

/** Ningún test escribe en el repo: la salida del probe siempre se intercepta. */
const noWrite = () => {};

function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

function scripted(responses: Array<Response | Error>): { fetchImpl: typeof fetch; calls: Recorded[] } {
  const calls: Recorded[] = [];
  const fetchImpl = (async (input: string | URL | Request, init: RequestInit = {}) => {
    calls.push({ url: String(input), init });
    const next = responses.shift();
    if (!next) throw new Error("respuesta no programada");
    if (next instanceof Error) throw next;
    return next;
  }) as unknown as typeof fetch;
  return { fetchImpl, calls };
}

const CONFIG = { baseUrl: BASE, apiKey: API_KEY, secretKey: SECRET_KEY, secrets: [API_KEY, SECRET_KEY] };

const ENV = {
  VEMPER_API_KEY: API_KEY,
  VEMPER_SECRET_KEY: SECRET_KEY,
  VEMPER_API_BASE_URL: BASE,
};

test("maskSecrets: reemplaza el valor exacto y no deja rastro de la clave", () => {
  const out = maskSecrets(`clave=${API_KEY} firma=${SECRET_KEY}`, [API_KEY, SECRET_KEY]);
  assert.equal(out.includes(API_KEY), false);
  assert.equal(out.includes(SECRET_KEY), false);
  assert.equal(out, "clave=[REDACTED] firma=[REDACTED]");
});

test("maskSecrets: ignora strings cortos (no enmascara por accidente)", () => {
  assert.equal(maskSecrets("abc", ["abc"]), "abc");
});

test("maskBody: enmascara claves sensibles aunque el valor no parezca un token", () => {
  const masked = maskBody({
    user: "jugador",
    token: "valor-cualquiera",
    account: { password: "x", email: "a@b.c" },
    price: "10.00",
    stock: 3,
  });
  assert.deepEqual(masked, {
    user: "jugador",
    token: "[REDACTED]",
    account: { password: "[REDACTED]", email: "[REDACTED]" },
    price: "10.00",
    stock: 3,
  });
});

test("maskBody: enmascara llaves vpg_, hex largo y JWT dentro de campos normales", () => {
  const masked = maskBody({ note: `usa ${API_KEY} y ${SECRET_KEY}`, ok: 1 });
  assert.equal(JSON.stringify(masked).includes(API_KEY), false);
  assert.equal(JSON.stringify(masked).includes(SECRET_KEY), false);
  assert.equal(masked.ok, 1);
});

test("maskBody: recorta strings largos y lista grande sin explotar", () => {
  const masked = maskBody({ blob: "x".repeat(5000), list: Array.from({ length: 30 }, (_, i) => i) });
  assert.ok(typeof masked.blob === "string" && masked.blob.length <= 301);
  assert.equal((masked.list as unknown[]).length, 4);
});

test("assertReadOnly: cualquier método que no sea GET es rechazado antes de la red", () => {
  assert.doesNotThrow(() => assertReadOnly("GET"));
  assert.throws(() => assertReadOnly("POST"), /probe_read_only/);
  assert.throws(() => assertReadOnly("DELETE"), /probe_read_only/);
});

test("readWhitelist: catálogo GET acotado; search y order sólo cuando se piden", () => {
  assert.deepEqual(readWhitelist().map((entry) => entry.path), [
    "/balance",
    "/products?page=1&limit=10",
    "/categories",
  ]);
  const withSearch = readWhitelist(undefined, "Mobile Legends");
  assert.ok(withSearch.some((entry) => entry.path === "/products?search=Mobile%20Legends&page=1&limit=5"));
  const withOrder = readWhitelist("42");
  assert.equal(withOrder.at(-1)?.path, "/orders/42");
});

test("readConfig: exige base https y el PAR de llaves (X-API-Key + X-Secret-Key)", () => {
  assert.equal(readConfig({}), null);
  assert.equal(readConfig({ VEMPER_API_KEY: API_KEY, VEMPER_API_BASE_URL: BASE }), null);
  assert.equal(
    readConfig({ VEMPER_API_KEY: API_KEY, VEMPER_SECRET_KEY: SECRET_KEY, VEMPER_API_BASE_URL: "http://x.dev" }),
    null,
  );
  const config = readConfig({ ...ENV, VEMPER_API_BASE_URL: `${BASE}/`, VEMPER_WEBHOOK_SECRET: "" });
  assert.equal(config?.baseUrl, BASE);
  assert.equal(config?.secretKey, SECRET_KEY);
  assert.deepEqual(config?.secrets, [API_KEY, SECRET_KEY, ""]);
});

test("createThrottle: respeta 1 req/s entre llamadas sin esperar de verdad", async () => {
  let clock = 0;
  const slept: number[] = [];
  const waitTurn = createThrottle({
    now: () => clock,
    sleep: async (ms) => {
      slept.push(ms);
      clock += ms;
    },
  });
  await waitTurn();
  clock += 300;
  await waitTurn();
  await waitTurn();
  assert.deepEqual(slept, [700, 1000]);
});

test("runProbe: sin config no hace ninguna petición y falla tipado", async () => {
  const { fetchImpl, calls } = scripted([]);
  const result = await runProbe({ env: { VEMPER_API_KEY: API_KEY }, fetchImpl, log: () => {} });
  assert.equal(result.ok, false);
  assert.equal(result.ok === false && result.code, "probe_sin_config");
  assert.equal(calls.length, 0);
});

test("runProbe: manda el par de cabeceras documentado y recorre sólo la allowlist", async () => {
  const { fetchImpl, calls } = scripted([
    json(200, { data: { balance: 25 } }, { "x-ratelimit-limit": "30" }),
    json(200, { data: { products: [] } }),
    json(200, { data: [] }),
  ]);
  const result = await runProbe({ env: ENV, fetchImpl, sleep: async () => {}, log: () => {}, writeFile: noWrite });

  assert.equal(result.ok, true);
  assert.equal(calls.length, 3);
  for (const call of calls) assert.equal(call.init.method, "GET");
  const headers = calls[0].init.headers as Record<string, string>;
  assert.equal(headers["X-API-Key"], API_KEY);
  assert.equal(headers["X-Secret-Key"], SECRET_KEY);
  assert.equal(calls[1].url, `${BASE}/products?page=1&limit=10`);
});

test("runProbe: 401 → auth no verificada, sin salir de la allowlist", async () => {
  const { fetchImpl, calls } = scripted([json(401, {})]);
  const result = await runProbe({ env: ENV, fetchImpl, sleep: async () => {}, log: () => {}, writeFile: noWrite });
  assert.equal(result.ok, false);
  assert.equal(result.ok === false && result.code, "auth_no_verificada");
  assert.equal(calls.length, 1);
});

test("runProbe: 429 con Retry-After espera lo pedido y reintenta como GET", async () => {
  const { fetchImpl, calls } = scripted([
    json(429, {}, { "retry-after": "2", "x-ratelimit-remaining": "0" }),
    json(200, { data: { balance: 1 } }),
    json(200, { data: { products: [] } }),
    json(200, { data: [] }),
  ]);
  const slept: number[] = [];
  const result = await runProbe({
    env: ENV,
    fetchImpl,
    sleep: async (ms: number) => {
      slept.push(ms);
    },
    log: () => {},
    writeFile: noWrite,
  });
  assert.equal(result.ok, true);
  assert.ok(slept.includes(2000));
  assert.ok(calls.every((call) => call.init.method === "GET"));
});

test("runProbe: el documento publicado nunca contiene la clave ni la firma", async () => {
  const { fetchImpl } = scripted([
    json(200, { data: { balance: 1, echo: API_KEY, nested: { secret: SECRET_KEY } } }),
    json(200, { data: { products: [] } }),
    json(200, { data: [] }),
  ]);
  const writes: string[] = [];
  const result = await runProbe({
    env: { ...ENV, VEMPER_WEBHOOK_SECRET: SECRET_KEY },
    fetchImpl,
    sleep: async () => {},
    log: () => {},
    writeFile: (_path: string, content: string) => {
      writes.push(content);
    },
  });
  assert.equal(result.ok, true);
  const published = writes.join("\n");
  assert.equal(published.includes(API_KEY), false);
  assert.equal(published.includes(SECRET_KEY), false);
  // Se publica el NOMBRE del esquema aceptado (evidencia de NV-5), nunca una cabecera con valor.
  assert.equal(published.includes(`X-Secret-Key: ${SECRET_KEY}`), false);
});

test("runProbe: el presupuesto de peticiones acota la corrida", async () => {
  const { fetchImpl } = scripted(Array.from({ length: MAX_REQUESTS }, () => json(200, { data: {} })));
  const result = await runProbe({
    env: ENV,
    fetchImpl,
    sleep: async () => {},
    log: () => {},
    orderId: "1",
    writeFile: noWrite,
  });
  assert.equal(result.ok, true);
  const requests = result.ok ? result.requests : 0;
  assert.ok(typeof requests === "number" && requests <= MAX_REQUESTS);
});

test("authCandidates: una sola variante documentada con las dos cabeceras", () => {
  const candidates = authCandidates(API_KEY, SECRET_KEY);
  assert.equal(candidates.length, 1);
  assert.deepEqual(candidates[0].headers, { "X-API-Key": API_KEY, "X-Secret-Key": SECRET_KEY });
});
