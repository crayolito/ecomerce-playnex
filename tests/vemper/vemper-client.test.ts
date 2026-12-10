import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createVemperClient,
  readVemperConfig,
  type FetchLike,
  type VemperConfig,
} from "../../src/features/vemper/adapters/vemper/http-vemper-client.ts";
import type { ProviderRequestRecord } from "../../src/features/vemper/data/provider-requests.ts";

const BASE = "https://api.vemper.example/api/v2";

const CONFIG: VemperConfig = {
  baseUrl: BASE,
  apiKey: "vpg_test_key",
  secretKey: "secret_test_value",
  timeoutMs: 50,
  connectTimeoutMs: 40,
};

function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

type Recorded = { url: string; init: RequestInit };

function scriptedFetch(
  responses: Array<Response | Error>,
): { fetchImpl: FetchLike; calls: Recorded[] } {
  const calls: Recorded[] = [];
  const fetchImpl: FetchLike = async (url, init) => {
    calls.push({ url, init });
    const next = responses.shift();
    if (!next) throw new Error("respuesta no programada");
    if (next instanceof Error) throw next;
    return next;
  };
  return { fetchImpl, calls };
}

function headersOf(call: Recorded): Record<string, string> {
  return call.init.headers as Record<string, string>;
}

test("readVemperConfig: exige el PAR de llaves y base HTTPS", () => {
  assert.equal(readVemperConfig({}), null);
  assert.equal(readVemperConfig({ VEMPER_API_KEY: "vpg_a" }), null);
  assert.equal(readVemperConfig({ VEMPER_SECRET_KEY: "s" }), null);
  assert.equal(
    readVemperConfig({ VEMPER_API_KEY: "vpg_a", VEMPER_SECRET_KEY: "s" }),
    null,
  );
  assert.equal(
    readVemperConfig({
      VEMPER_API_KEY: "vpg_a",
      VEMPER_SECRET_KEY: "s",
      VEMPER_API_BASE_URL: "http://api.vemper.example/api/v2",
    }),
    null,
  );

  const defaults = readVemperConfig({
    VEMPER_API_KEY: " vpg_a ",
    VEMPER_SECRET_KEY: " s ",
    VEMPER_API_BASE_URL: `${BASE}/`,
    VEMPER_HTTP_TIMEOUT_MS: "no-es-numero",
  });
  assert.deepEqual(defaults, {
    apiKey: "vpg_a",
    secretKey: "s",
    baseUrl: BASE,
    timeoutMs: 10_000,
    connectTimeoutMs: 5_000,
  });

  const explicit = readVemperConfig({
    VEMPER_API_KEY: "vpg_a",
    VEMPER_SECRET_KEY: "s",
    VEMPER_API_BASE_URL: BASE,
    VEMPER_HTTP_TIMEOUT_MS: "1500",
    VEMPER_HTTP_CONNECT_TIMEOUT_MS: "700",
  });
  assert.equal(explicit?.timeoutMs, 1500);
  assert.equal(explicit?.connectTimeoutMs, 700);
});

test("con una sola llave: `config` sin tocar la red", async () => {
  const { fetchImpl, calls } = scriptedFetch([]);
  const client = createVemperClient({
    config: readVemperConfig({
      VEMPER_API_KEY: "vpg_solo_una",
      VEMPER_API_BASE_URL: BASE,
    }),
    fetchImpl,
  });

  const result = await client.getBalance();

  assert.equal(result.ok, false);
  assert.equal(result.ok === false && result.kind, "config");
  assert.equal(calls.length, 0);
});

test("GET /balance: par de cabeceras, sobre `data` y sin secretos en el registro", async () => {
  const { fetchImpl, calls } = scriptedFetch([json(200, { data: { balance: 0.49 } })]);
  const records: ProviderRequestRecord[] = [];
  const client = createVemperClient({
    config: CONFIG,
    fetchImpl,
    onAttempt: (record) => {
      records.push(record);
    },
    now: () => 1000,
  });

  const result = await client.getBalance();

  assert.equal(result.ok, true);
  assert.deepEqual(result.ok === true && result.body, { balance: 0.49 });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, `${BASE}/balance`);
  const headers = headersOf(calls[0]);
  assert.equal(headers["X-API-Key"], "vpg_test_key");
  assert.equal(headers["X-Secret-Key"], "secret_test_value");
  assert.ok(
    !Object.keys(headers).some((name) => /idempotency/i.test(name)),
    "Vemper idempotiza por order_id; no lleva Idempotency-Key",
  );
  assert.equal(records.length, 1);
  assert.equal(records[0].endpoint, "/balance");
  assert.equal(records[0].provider, "vemper");
  assert.equal(records[0].error, null);
  assert.ok(!JSON.stringify(records).includes("vpg_test_key"));
  assert.ok(!JSON.stringify(records).includes("secret_test_value"));
});

test("2xx ambigua (sin `data` o JSON roto) → `transient`, jamás `ok`", async () => {
  const rootShape = { success: true, balance: 99 };
  const noData = scriptedFetch([json(200, rootShape), json(200, rootShape), json(200, rootShape)]);
  const broken = () => Promise.resolve(new Response("<html>", { status: 200 }));
  const results = [
    await createVemperClient({ config: CONFIG, fetchImpl: noData.fetchImpl, sleep: async () => {} }).getBalance(),
    await createVemperClient({ config: CONFIG, fetchImpl: broken, sleep: async () => {} }).getOrder("ORDER-1"),
  ];

  for (const result of results) {
    assert.equal(result.ok, false);
    assert.equal(result.ok === false && result.kind, "transient");
  }
  // `{ success, balance }` en la raíz nunca se lee como éxito; se reintenta igual.
  assert.equal(results[0].ok === false && results[0].status, 200);
  assert.equal(noData.calls.length, 3);
});

test("400: negocio uniforme, SIN reintento y sin persistir el detalle", async () => {
  const { fetchImpl, calls } = scriptedFetch([
    json(400, { error: { code: "INSUFFICIENT_BALANCE", message: "Saldo insuficiente" } }),
  ]);
  const records: ProviderRequestRecord[] = [];
  const client = createVemperClient({
    config: CONFIG,
    fetchImpl,
    onAttempt: (record) => {
      records.push(record);
    },
    sleep: async () => {},
  });

  const result = await client.createOrder({
    orderId: "ORDER-400",
    products: [{ priceId: "price-1", quantity: 1 }],
    correlationId: "corr-400",
  });

  assert.equal(result.ok, false);
  assert.equal(result.ok === false && result.kind, "business");
  assert.equal(result.ok === false && result.status, 400);
  assert.equal(result.ok === false && result.detail, "Saldo insuficiente");
  assert.equal(calls.length, 1);
  assert.equal(records[0].error, "business:400");
  assert.equal(records[0].correlationId, "corr-400");
  assert.ok(!JSON.stringify(records).includes("Saldo insuficiente"));
});

test("401: `config` sin reintento (llave rechazada)", async () => {
  const { fetchImpl, calls } = scriptedFetch([
    json(401, { error: { code: "API_MAYORISTA_UNAUTHORIZED" } }),
  ]);
  const records: ProviderRequestRecord[] = [];
  const client = createVemperClient({
    config: CONFIG,
    fetchImpl,
    onAttempt: (record) => {
      records.push(record);
    },
    sleep: async () => {},
  });

  const result = await client.getBalance();

  assert.equal(result.ok, false);
  assert.equal(result.ok === false && result.kind, "config");
  assert.equal(calls.length, 1);
  assert.equal(records[0].error, "config:401");
});

test("429 con Retry-After: espera lo pedido y reusa el MISMO order_id", async () => {
  const { fetchImpl, calls } = scriptedFetch([
    json(429, {}, { "retry-after": "2" }),
    json(201, { data: { order: { id: "uuid-1", external_order_id: "ORDER-2024-001" } } }),
  ]);
  const slept: number[] = [];
  const records: ProviderRequestRecord[] = [];
  const client = createVemperClient({
    config: CONFIG,
    fetchImpl,
    onAttempt: (record) => {
      records.push(record);
    },
    sleep: async (ms) => {
      slept.push(ms);
    },
  });

  const result = await client.createOrder({
    orderId: "ORDER-2024-001",
    products: [
      { priceId: "price-uuid", quantity: 2, additionalFields: { player_id: "123" } },
      { priceId: "price-2", quantity: 1 },
    ],
    correlationId: "corr-429",
  });

  assert.equal(result.ok, true);
  assert.deepEqual(result.ok === true && result.body, {
    order: { id: "uuid-1", external_order_id: "ORDER-2024-001" },
  });
  assert.equal(calls.length, 2);
  assert.equal(slept.length, 1);
  assert.ok(slept[0] >= 2000, `esperó ${slept[0]} ms`);
  assert.equal(records.length, 2);
  assert.equal(records[0].error, "rate_limited:429");

  const expectedBody = {
    order_id: "ORDER-2024-001",
    products: [
      { price_id: "price-uuid", quantity: 2, additional_fields: { player_id: "123" } },
      { price_id: "price-2", quantity: 1 },
    ],
  };
  assert.deepEqual(JSON.parse(String(calls[0].init.body)), expectedBody);
  assert.deepEqual(JSON.parse(String(calls[1].init.body)), expectedBody);
  assert.equal(headersOf(calls[1])["X-Secret-Key"], "secret_test_value");
});

test("429 sin Retry-After: aplica el backoff propio", async () => {
  const { fetchImpl } = scriptedFetch([json(429, {}), json(200, { data: {} })]);
  const slept: number[] = [];
  const client = createVemperClient({
    config: CONFIG,
    fetchImpl,
    random: () => 0.5,
    sleep: async (ms) => {
      slept.push(ms);
    },
  });

  const result = await client.getBalance();

  assert.equal(result.ok, true);
  assert.deepEqual(slept, [250]);
});

test("5xx: tres intentos y luego `transient`", async () => {
  const { fetchImpl, calls } = scriptedFetch([
    json(503, {}),
    json(500, {}),
    json(502, {}),
  ]);
  const client = createVemperClient({ config: CONFIG, fetchImpl, sleep: async () => {} });

  const result = await client.listProducts();

  assert.equal(result.ok, false);
  assert.equal(result.ok === false && result.kind, "transient");
  assert.equal(calls.length, 3);
});

test("timeout total: aborta por reloj y clasifica `timeout`", async () => {
  const hanging: FetchLike = (_url, init) =>
    new Promise<Response>((_resolve, reject) => {
      init.signal?.addEventListener("abort", () => {
        reject(new DOMException("aborted", "AbortError"));
      });
    });
  const client = createVemperClient({
    config: { ...CONFIG, timeoutMs: 5, connectTimeoutMs: 50 },
    fetchImpl: hanging,
    sleep: async () => {},
  });

  const result = await client.getBalance();

  assert.equal(result.ok, false);
  assert.equal(result.ok === false && result.kind, "timeout");
  assert.equal(result.ok === false && result.status, null);
});

test("timeout de conexión: corta los headers antes que el total", async () => {
  const hanging: FetchLike = (_url, init) =>
    new Promise<Response>((_resolve, reject) => {
      init.signal?.addEventListener("abort", () => {
        reject(new DOMException("aborted", "AbortError"));
      });
    });
  const client = createVemperClient({
    config: { ...CONFIG, timeoutMs: 60_000, connectTimeoutMs: 5 },
    fetchImpl: hanging,
    sleep: async () => {},
  });
  const startedAt = Date.now();

  const result = await client.getBalance();

  assert.ok(Date.now() - startedAt < 1000, "no esperó el timeout total");
  assert.equal(result.ok, false);
  assert.equal(result.ok === false && result.kind, "timeout");
});

test("error de red: `transient` reintentable", async () => {
  const { fetchImpl, calls } = scriptedFetch([
    new TypeError("fetch failed"),
    new TypeError("fetch failed"),
    new TypeError("fetch failed"),
  ]);
  const client = createVemperClient({ config: CONFIG, fetchImpl, sleep: async () => {} });

  const result = await client.getBalance();

  assert.equal(result.ok, false);
  assert.equal(result.ok === false && result.kind, "transient");
  assert.equal(result.ok === false && result.status, null);
  assert.equal(calls.length, 3);
});

test("GET /products: pagina sólo con page y limit (ambos)", async () => {
  const { fetchImpl, calls } = scriptedFetch([
    json(200, { data: { products: [], pagination: {} } }),
    json(200, { data: { products: [], pagination: {} } }),
  ]);
  const client = createVemperClient({ config: CONFIG, fetchImpl });

  await client.listProducts({ page: 2, limit: 50 });
  await client.listProducts();

  assert.equal(calls[0].url, `${BASE}/products?page=2&limit=50`);
  assert.equal(calls[1].url, `${BASE}/products`);
});

test("GET /orders/:id: funciona con el id que devolvió el create (NV-1)", async () => {
  const { fetchImpl, calls } = scriptedFetch([
    json(200, { data: { order: { status: "completed" } } }),
    json(200, { data: { order: { status: "pending" } } }),
  ]);
  const client = createVemperClient({ config: CONFIG, fetchImpl });

  await client.getOrder("ORDER-2024-001");
  await client.getOrder("a/b");

  assert.equal(calls[0].url, `${BASE}/orders/ORDER-2024-001`);
  assert.equal(calls[1].url, `${BASE}/orders/a%2Fb`);
});

test("contexto del job: correlationId y providerOrderId llegan al registro", async () => {
  const { fetchImpl } = scriptedFetch([json(200, { data: { balance: 1 } })]);
  const records: ProviderRequestRecord[] = [];
  const client = createVemperClient({
    config: CONFIG,
    fetchImpl,
    context: { correlationId: "corr-ctx", providerOrderId: "po-1" },
    onAttempt: (record) => {
      records.push(record);
    },
  });

  await client.getBalance();

  assert.equal(records[0].correlationId, "corr-ctx");
  assert.equal(records[0].providerOrderId, "po-1");
});
