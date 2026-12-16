/**
 * AC-OBS-06 (D9) — cabecera `x-correlation-id` saliente hacia los proveedores de
 * negocio (Vemper, ZonaMovie, Binance Pay); se omite si no hay correlación y no
 * altera cabeceras secretas ni la firma de Binance. Fetch fake, sin red.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { createVemperClient } from "../../src/features/vemper/adapters/vemper/http-vemper-client.ts";
import { createZonaMovieClient } from "../../src/features/vemper/adapters/zonamovie/http-zonamovie-client.ts";
import { createBinancePayClient } from "../../src/features/payments/lib/binance-client.ts";
import { binancePaySign } from "../../src/features/payments/lib/binance-hmac.ts";
import type { BinancePayConfig } from "../../src/features/payments/lib/binance-config.ts";

const CORRELATION_ID = "abcdef01-2345-4789-abcd-ef0123456789";

type Recorded = { url: string; init: RequestInit };

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function scriptedFetch(responses: Response[]): {
  fetchImpl: (url: string, init: RequestInit) => Promise<Response>;
  calls: Recorded[];
} {
  const calls: Recorded[] = [];
  const fetchImpl = async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    const next = responses.shift();
    if (!next) throw new Error("respuesta no programada");
    return next;
  };
  return { fetchImpl, calls };
}

function headersOf(call: Recorded): Record<string, string> {
  return call.init.headers as Record<string, string>;
}

test("AC-OBS-06: Vemper envía x-correlation-id del contexto y conserva sus secretos", async () => {
  const { fetchImpl, calls } = scriptedFetch([json(200, { data: { balance: 1 } })]);
  const client = createVemperClient({
    config: {
      baseUrl: "https://api.vemper.example/api/v2",
      apiKey: "vpg_test_key",
      secretKey: "secret_test_value",
      timeoutMs: 50,
      connectTimeoutMs: 40,
    },
    fetchImpl,
    context: { correlationId: CORRELATION_ID },
  });

  const result = await client.getBalance();
  assert.equal(result.ok, true);
  assert.equal(calls.length, 1);
  const headers = headersOf(calls[0]!);
  assert.equal(headers["x-correlation-id"], CORRELATION_ID);
  assert.equal(headers["X-API-Key"], "vpg_test_key");
  assert.equal(headers["X-Secret-Key"], "secret_test_value");
});

test("AC-OBS-06: Vemper omite x-correlation-id si no hay correlación", async () => {
  const { fetchImpl, calls } = scriptedFetch([json(200, { data: { balance: 1 } })]);
  const client = createVemperClient({
    config: {
      baseUrl: "https://api.vemper.example/api/v2",
      apiKey: "vpg_test_key",
      secretKey: "secret_test_value",
      timeoutMs: 50,
      connectTimeoutMs: 40,
    },
    fetchImpl,
  });

  const result = await client.getBalance();
  assert.equal(result.ok, true);
  assert.equal("x-correlation-id" in headersOf(calls[0]!), false);
});

test("AC-OBS-06: ZonaMovie envía x-correlation-id del contexto y conserva X-API-Key", async () => {
  const { fetchImpl, calls } = scriptedFetch([json(200, { user: "u" })]);
  const client = createZonaMovieClient({
    config: {
      baseUrl: "https://zone.example/api/v1/public",
      apiKey: "ak_test",
      timeoutMs: 50,
      minIntervalMs: 0,
    },
    fetchImpl,
    context: { correlationId: CORRELATION_ID },
  });

  const result = await client.me();
  assert.equal(result.ok, true);
  const headers = headersOf(calls[0]!);
  assert.equal(headers["x-correlation-id"], CORRELATION_ID);
  assert.equal(headers["X-API-Key"], "ak_test");
});

test("AC-OBS-06: ZonaMovie omite x-correlation-id si no hay correlación", async () => {
  const { fetchImpl, calls } = scriptedFetch([json(200, { user: "u" })]);
  const client = createZonaMovieClient({
    config: {
      baseUrl: "https://zone.example/api/v1/public",
      apiKey: "ak_test",
      timeoutMs: 50,
      minIntervalMs: 0,
    },
    fetchImpl,
  });

  const result = await client.me();
  assert.equal(result.ok, true);
  assert.equal("x-correlation-id" in headersOf(calls[0]!), false);
});

const BINANCE_CONFIG: BinancePayConfig = {
  apiKey: "merchant-key",
  apiSecret: "api-secret",
  merchantId: "merchant-id",
  webhookPublicKey: "-----BEGIN PUBLIC KEY-----\nM\n-----END PUBLIC KEY-----",
  baseUrl: "https://bpay.example",
};

function binanceFetch(): {
  fetchImpl: (url: string, init: RequestInit) => Promise<{
    ok: boolean;
    status: number;
    text(): Promise<string>;
  }>;
  calls: Recorded[];
} {
  const calls: Recorded[] = [];
  const fetchImpl = async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return {
      ok: true,
      status: 200,
      text: async () =>
        JSON.stringify({ data: { prepayId: "prepay-1", checkoutUrl: "https://pay.example/1" } }),
    };
  };
  return { fetchImpl, calls };
}

test("AC-OBS-06: Binance Pay envía x-correlation-id sin alterar la firma", async () => {
  const { fetchImpl, calls } = binanceFetch();
  const client = createBinancePayClient(BINANCE_CONFIG, fetchImpl, CORRELATION_ID);

  await client.createOrder({
    merchantTradeNo: "trade-1",
    fiatAmount: "10.00",
    currency: "USD",
    description: "Order P-1",
  });
  assert.equal(calls.length, 1);
  const headers = headersOf(calls[0]!);
  assert.equal(headers["x-correlation-id"], CORRELATION_ID);
  assert.equal(headers["BinancePay-Certificate-SN"], BINANCE_CONFIG.apiKey);
  assert.equal(
    headers["BinancePay-Signature"],
    binancePaySign({
      timestamp: headers["BinancePay-Timestamp"]!,
      nonce: headers["BinancePay-Nonce"]!,
      body: String(calls[0]!.init.body),
      apiSecret: BINANCE_CONFIG.apiSecret,
    }),
  );
});

test("AC-OBS-06: Binance Pay omite x-correlation-id si no hay correlación", async () => {
  const { fetchImpl, calls } = binanceFetch();
  const client = createBinancePayClient(BINANCE_CONFIG, fetchImpl);

  await client.createOrder({
    merchantTradeNo: "trade-2",
    fiatAmount: "10.00",
    currency: "USD",
    description: "Order P-2",
  });
  assert.equal("x-correlation-id" in headersOf(calls[0]!), false);
});
