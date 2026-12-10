import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createZonaMovieClient,
  readZonaMovieConfig,
  type FetchLike,
  type ZonaMovieConfig,
} from "../../src/features/vemper/adapters/zonamovie/http-zonamovie-client.ts";
import type { ProviderRequestRecord } from "../../src/features/vemper/data/provider-requests.ts";

const CONFIG: ZonaMovieConfig = {
  baseUrl: "https://zone.example/api/v1/public",
  apiKey: "ak_test",
  timeoutMs: 50,
  /** Los tests no esperan: el throttle tiene su propio test. */
  minIntervalMs: 0,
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

test("readZonaMovieConfig: sin clave o base → null; exige https", () => {
  assert.equal(readZonaMovieConfig({}), null);
  assert.equal(readZonaMovieConfig({ ZONAMOVIE_API_KEY: "ak" }), null);
  assert.equal(
    readZonaMovieConfig({ ZONAMOVIE_API_KEY: "ak", ZONAMOVIE_API_BASE_URL: "http://x" }),
    null,
  );
  const config = readZonaMovieConfig({
    ZONAMOVIE_API_KEY: "ak",
    ZONAMOVIE_API_BASE_URL: "https://zone.example/api/v1/public/",
    ZONAMOVIE_HTTP_TIMEOUT_MS: "1500",
  });
  assert.deepEqual(config, {
    apiKey: "ak",
    baseUrl: "https://zone.example/api/v1/public",
    timeoutMs: 1500,
    minIntervalMs: 250,
  });
});

test("sin configuración: falla `config` sin tocar la red (Z1.4)", async () => {
  const { fetchImpl, calls } = scriptedFetch([]);
  const client = createZonaMovieClient({ config: null, fetchImpl });

  const result = await client.me();

  assert.equal(result.ok, false);
  assert.equal(result.ok === false && result.kind, "config");
  assert.equal(calls.length, 0);
});

test("GET /me: manda X-API-Key y el registro no contiene el secreto", async () => {
  const { fetchImpl, calls } = scriptedFetch([json(200, { user: "u" })]);
  const records: ProviderRequestRecord[] = [];
  const client = createZonaMovieClient({
    config: CONFIG,
    fetchImpl,
    onAttempt: (record) => {
      records.push(record);
    },
    now: () => 1000,
  });

  const result = await client.me();

  assert.equal(result.ok, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://zone.example/api/v1/public/me");
  const headers = calls[0].init.headers as Record<string, string>;
  assert.equal(headers["X-API-Key"], "ak_test");
  assert.ok(!JSON.stringify(records).includes("ak_test"));
  assert.equal(records[0].endpoint, "/me");
  assert.equal(records[0].provider, "zonamovie");
  assert.equal(records[0].error, null);
});

test("400: negocio, con detail para clasificar y SIN reintento", async () => {
  const { fetchImpl, calls } = scriptedFetch([json(400, { detail: "Saldo insuficiente" })]);
  const records: ProviderRequestRecord[] = [];
  const client = createZonaMovieClient({
    config: CONFIG,
    fetchImpl,
    onAttempt: (record) => {
      records.push(record);
    },
    sleep: async () => {},
  });

  const result = await client.createLine({
    planId: 3,
    notes: "playnex:abc",
    idempotencyKey: "abc-1",
    correlationId: "corr",
  });

  assert.equal(result.ok, false);
  assert.equal(result.ok === false && result.kind, "business");
  assert.equal(result.ok === false && result.detail, "Saldo insuficiente");
  assert.equal(calls.length, 1);
  assert.equal(records[0].error, "business:400");
  assert.ok(!JSON.stringify(records).includes("Saldo insuficiente"));
});

test("429 con Retry-After: espera lo pedido y reintenta con la MISMA clave", async () => {
  const { fetchImpl, calls } = scriptedFetch([
    json(429, {}, { "retry-after": "2" }),
    json(200, { id: 7 }),
  ]);
  const slept: number[] = [];
  const records: ProviderRequestRecord[] = [];
  const client = createZonaMovieClient({
    config: CONFIG,
    fetchImpl,
    onAttempt: (record) => {
      records.push(record);
    },
    sleep: async (ms) => {
      slept.push(ms);
    },
  });

  const result = await client.createLine({
    planId: 3,
    notes: "playnex:abc",
    idempotencyKey: "abc-1",
    correlationId: "corr",
  });

  assert.equal(result.ok, true);
  assert.equal(calls.length, 2);
  assert.equal(slept.length, 1);
  assert.ok(slept[0] >= 2000, `esperó ${slept[0]} ms`);
  const first = calls[0].init.headers as Record<string, string>;
  const second = calls[1].init.headers as Record<string, string>;
  assert.equal(first["Idempotency-Key"], "abc-1");
  assert.equal(second["Idempotency-Key"], "abc-1");
  assert.equal(records[0].error, "rate_limited:429");
  assert.equal(records[0].correlationId, "corr");

  const body = JSON.parse(String(calls[0].init.body)) as Record<string, unknown>;
  assert.deepEqual(body, { plan_id: 3, notes: "playnex:abc" });
});

test("5xx: tres intentos y luego `transient`", async () => {
  const { fetchImpl, calls } = scriptedFetch([
    json(503, {}),
    json(500, {}),
    json(502, {}),
  ]);
  const client = createZonaMovieClient({
    config: CONFIG,
    fetchImpl,
    sleep: async () => {},
  });

  const result = await client.credits();

  assert.equal(result.ok, false);
  assert.equal(result.ok === false && result.kind, "transient");
  assert.equal(calls.length, 3);
});

test("timeout: aborta por reloj y clasifica `timeout`", async () => {
  const hanging: FetchLike = (_url, init) =>
    new Promise<Response>((_resolve, reject) => {
      init.signal?.addEventListener("abort", () => {
        reject(new DOMException("aborted", "AbortError"));
      });
    });
  const client = createZonaMovieClient({
    config: { ...CONFIG, timeoutMs: 5 },
    fetchImpl: hanging,
    sleep: async () => {},
  });

  const result = await client.plans();

  assert.equal(result.ok, false);
  assert.equal(result.ok === false && result.kind, "timeout");
});

test("error de red: `transient` reintentable", async () => {
  const { fetchImpl, calls } = scriptedFetch([
    new TypeError("fetch failed"),
    new TypeError("fetch failed"),
    new TypeError("fetch failed"),
  ]);
  const client = createZonaMovieClient({
    config: CONFIG,
    fetchImpl,
    sleep: async () => {},
  });

  const result = await client.me();

  assert.equal(result.ok, false);
  assert.equal(result.ok === false && result.kind, "transient");
  assert.equal(result.ok === false && result.status, null);
  assert.equal(calls.length, 3);
});

test("2xx con JSON roto: ambiguo → `transient`, jamás `ok`", async () => {
  const { fetchImpl } = scriptedFetch([
    new Response("<html>", { status: 200 }),
    new Response("<html>", { status: 200 }),
    new Response("<html>", { status: 200 }),
  ]);
  const client = createZonaMovieClient({ config: CONFIG, fetchImpl, sleep: async () => {} });

  const result = await client.line("42");

  assert.equal(result.ok, false);
  assert.equal(result.ok === false && result.kind, "transient");
  assert.equal(result.ok === false && result.status, 200);
});

test("GET /lines: pagina y topa per_page en 200; ficha barata sin credenciales", async () => {
  const { fetchImpl, calls } = scriptedFetch([json(200, { data: [] }), json(200, {})]);
  const client = createZonaMovieClient({ config: CONFIG, fetchImpl });

  await client.lines({ page: 2, perPage: 500, status: "active" });
  await client.line("abc", { credentials: false });

  assert.equal(
    calls[0].url,
    "https://zone.example/api/v1/public/lines?page=2&per_page=200&status=active",
  );
  assert.equal(
    calls[1].url,
    "https://zone.example/api/v1/public/lines/abc?credentials=false",
  );
});

test("throttle: espacia requests entre llamadas (y también entre reintentos)", async () => {
  const waits: number[] = [];
  let clock = 0;
  const { fetchImpl } = scriptedFetch([
    json(200, { ok: 1 }),
    json(200, { ok: 2 }),
    json(429, {}, { "retry-after": "0" }),
    json(200, { ok: 3 }),
  ]);
  const client = createZonaMovieClient({
    config: { ...CONFIG, minIntervalMs: 1000 },
    fetchImpl,
    now: () => clock,
    sleep: async (ms) => {
      waits.push(ms);
      clock += ms;
    },
    random: () => 0,
  });

  await client.me();
  clock += 100; // sólo pasaron 100 ms desde la request anterior
  await client.me();

  assert.equal(waits[0], 900, "espera el faltante para llegar a 1000 ms");

  clock += 1000;
  await client.credits(); // 429 → reintenta: backoff del 429 + lo que falta del throttle
  assert.deepEqual(waits, [900, 200, 800], "el reintento espera backoff (200) y throttle (800)");
});

test("throttle: minIntervalMs=0 no espera nada", async () => {
  const waits: number[] = [];
  let clock = 0;
  const { fetchImpl } = scriptedFetch([json(200, {}), json(200, {})]);
  const client = createZonaMovieClient({
    config: { ...CONFIG, minIntervalMs: 0 },
    fetchImpl,
    now: () => clock,
    sleep: async (ms) => {
      waits.push(ms);
      clock += ms;
    },
  });

  await client.me();
  await client.me();
  assert.deepEqual(waits, []);
});

test("readZonaMovieConfig: ZONAMOVIE_MIN_INTERVAL_MS se valida y se acota", () => {
  const base = { ZONAMOVIE_API_KEY: "ak", ZONAMOVIE_API_BASE_URL: "https://zone.example/api/v1/public" };
  assert.equal(readZonaMovieConfig(base)?.minIntervalMs, 250);
  assert.equal(readZonaMovieConfig({ ...base, ZONAMOVIE_MIN_INTERVAL_MS: "0" })?.minIntervalMs, 0);
  assert.equal(readZonaMovieConfig({ ...base, ZONAMOVIE_MIN_INTERVAL_MS: "750.9" })?.minIntervalMs, 750);
  assert.equal(readZonaMovieConfig({ ...base, ZONAMOVIE_MIN_INTERVAL_MS: "-5" })?.minIntervalMs, 250);
  assert.equal(readZonaMovieConfig({ ...base, ZONAMOVIE_MIN_INTERVAL_MS: "999999" })?.minIntervalMs, 10_000);
  assert.equal(readZonaMovieConfig({ ...base, ZONAMOVIE_MIN_INTERVAL_MS: "abc" })?.minIntervalMs, 250);
});
