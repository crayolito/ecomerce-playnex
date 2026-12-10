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

const API_KEY = "eyJhbGciOiJIUzI1NiJ9.c2VjcmV0LXBheWxvYWQ.c2lnbmF0dXJlLXZhbHVl";
const SECRET = "a".repeat(64);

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

const CONFIG = {
  baseUrl: "https://api.vemper.example/v2",
  apiKey: API_KEY,
  secrets: [API_KEY, SECRET],
};

test("maskSecrets: reemplaza el valor exacto y no deja rastro de la clave", () => {
  const out = maskSecrets(`clave=${API_KEY} firma=${SECRET}`, [API_KEY, SECRET]);
  assert.equal(out.includes(API_KEY), false);
  assert.equal(out.includes(SECRET), false);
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

test("maskBody: enmascara strings con forma de JWT o hex largo dentro de campos normales", () => {
  const masked = maskBody({ note: `usa ${API_KEY} y ${SECRET}`, ok: 1 });
  assert.equal(JSON.stringify(masked).includes(API_KEY), false);
  assert.equal(JSON.stringify(masked).includes(SECRET), false);
  assert.equal(masked.ok, 1);
});

test("maskBody: recorta strings largos y lista grande sin explotar", () => {
  const masked = maskBody({ blob: "x".repeat(5000), list: Array.from({ length: 30 }, (_, i) => i) });
  assert.ok(typeof masked.blob === "string" && masked.blob.length <= 301);
  assert.equal((masked.list as unknown[]).length, 21);
});

test("assertReadOnly: cualquier método que no sea GET es rechazado antes de la red", () => {
  assert.doesNotThrow(() => assertReadOnly("GET"));
  assert.throws(() => assertReadOnly("POST"), /probe_read_only/);
  assert.throws(() => assertReadOnly("DELETE"), /probe_read_only/);
});

test("readWhitelist: solo las rutas GET previstas; `order` aparece sólo con id", () => {
  assert.deepEqual(readWhitelist().map((e) => e.path), ["/balance", "/products"]);
  assert.deepEqual(readWhitelist("42").map((e) => e.path), ["/balance", "/products", "/orders/42"]);
});

test("readConfig: sin URL o con http → null (nunca manda la clave en claro)", () => {
  assert.equal(readConfig({}), null);
  assert.equal(readConfig({ VEMPER_API_KEY: API_KEY }), null);
  assert.equal(readConfig({ VEMPER_API_KEY: API_KEY, VEMPER_API_BASE_URL: "http://x" }), null);
  const config = readConfig({
    VEMPER_API_KEY: API_KEY,
    VEMPER_API_BASE_URL: "https://api.vemper.example/v2/",
    VEMPER_SECRET_KEY: SECRET,
    VEMPER_WEBHOOK_SECRET: "",
  });
  assert.equal(config?.baseUrl, "https://api.vemper.example/v2");
  assert.deepEqual(config?.secrets, [API_KEY, SECRET, ""]);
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

test("runProbe: sin URL base no hace ninguna petición y falla tipado", async () => {
  const { fetchImpl, calls } = scripted([]);
  const result = await runProbe({ env: { VEMPER_API_KEY: API_KEY }, fetchImpl, log: () => {} });
  assert.equal(result.ok, false);
  assert.equal(result.ok === false && result.code, "probe_sin_config");
  assert.equal(calls.length, 0);
});

test("runProbe: detecta la variante de auth aceptada y no prueba las siguientes", async () => {
  const { fetchImpl, calls } = scripted([
    json(401, { detail: "no autorizado" }),
    json(200, { balance: "25.00", currency: "USD" }, { "x-ratelimit-limit": "60" }),
    json(200, { products: [{ id: 1, name: "Recarga", cost: "1.00", stock: 5 }] }),
  ]);
  const result = await runProbe({
    env: { VEMPER_API_KEY: API_KEY, VEMPER_API_BASE_URL: "https://api.vemper.example/v2" },
    fetchImpl,
    sleep: async () => {},
    log: () => {},
    out: "docs/proveedores/vemper-samples.md",
    writeFile: noWrite,
  });
  assert.equal(result.ok, true);
  assert.equal(calls.length, 3);
  assert.equal(calls[1].init.method, "GET");
  const headers = calls[1].init.headers as Record<string, string>;
  assert.equal(headers["X-API-Key"], API_KEY);
  assert.equal(calls[1].init.method, "GET");
});

test("runProbe: todas las variantes 401/403 → auth no verificada, sin tocar el catálogo", async () => {
  const { fetchImpl, calls } = scripted([json(401, {}), json(403, {}), json(401, {}), json(403, {})]);
  const result = await runProbe({
    env: { VEMPER_API_KEY: API_KEY, VEMPER_API_BASE_URL: "https://api.vemper.example/v2" },
    fetchImpl,
    sleep: async () => {},
    log: () => {},
  });
  assert.equal(result.ok, false);
  assert.equal(result.ok === false && result.code, "auth_no_verificada");
  assert.equal(calls.length, 4);
});

test("runProbe: 429 con Retry-After espera lo pedido y reintenta como GET", async () => {
  const { fetchImpl, calls } = scripted([
    json(429, {}, { "retry-after": "2", "x-ratelimit-remaining": "0" }),
    json(200, { balance: "1.00" }),
    json(200, { products: [] }),
  ]);
  const slept: number[] = [];
  const result = await runProbe({
    env: { VEMPER_API_KEY: API_KEY, VEMPER_API_BASE_URL: "https://api.vemper.example/v2" },
    fetchImpl,
    sleep: async (ms: number) => {
      slept.push(ms);
    },
    log: () => {},
    writeFile: noWrite,
  });
  assert.equal(result.ok, true);
  assert.equal(calls.length, 3);
  assert.ok(slept.includes(2000));
  assert.ok(calls.every((call) => call.init.method === "GET"));
});

test("runProbe: el cuerpo publicado nunca contiene la clave ni la firma", async () => {
  const { fetchImpl } = scripted([
    json(200, { balance: "1.00", echo: API_KEY, nested: { secret: SECRET } }),
    json(200, { products: [] }),
  ]);
  const writes: string[] = [];
  const result = await runProbe({
    env: { VEMPER_API_KEY: API_KEY, VEMPER_API_BASE_URL: "https://api.vemper.example/v2", VEMPER_SECRET_KEY: SECRET },
    fetchImpl,
    sleep: async () => {},
    log: () => {},
    out: "/tmp/vemper-probe-never.html",
    writeFile: (path: string, content: string) => {
      writes.push(content);
    },
  });
  assert.equal(result.ok, true);
  const published = writes.join("\n");
  assert.equal(published.includes(API_KEY), false);
  assert.equal(published.includes(SECRET), false);
  // Se publica el NOMBRE del esquema aceptado (evidencia de NV-5), nunca una línea de cabecera con valor.
  assert.equal(published.includes(`Bearer ${API_KEY}`), false);
  assert.equal(published.includes("X-API-Key: "), false);
});

test("runProbe: el presupuesto de peticiones acota la corrida", async () => {
  const { fetchImpl } = scripted(Array.from({ length: MAX_REQUESTS }, () => json(200, {})));
  const result = await runProbe({
    env: { VEMPER_API_KEY: API_KEY, VEMPER_API_BASE_URL: "https://api.vemper.example/v2" },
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

test("authCandidates: toda variante envía la clave, ninguna otra credencial", () => {
  const candidates = authCandidates(API_KEY);
  assert.equal(candidates.length, 4);
  for (const candidate of candidates) {
    const values = Object.values(candidate.headers);
    assert.equal(values.length, 1);
    assert.ok(values[0].includes(API_KEY));
  }
});
