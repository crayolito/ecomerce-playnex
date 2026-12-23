/**
 * S8 — ruta `POST /api/orders/[token]/binance/sync`: token como única
 * autorización (404 genérico/IDOR), body estricto, rate limit 30/min por hash
 * de token + IP, disparo condicional de la sincronización SAPI y respuesta con
 * allowlist (sin `raw_confirmation`, secretos ni PII).
 */
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import type { Pool } from "pg";
import {
  ensureSchemaOnce,
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
} from "../../scripts/pg-test-harness.mjs";
import { POST } from "../../src/app/api/orders/[token]/binance/sync/route.ts";
import { ORDER_NOT_FOUND, RATE_LIMITED, VALIDATION_FAILED } from "../../src/lib/errors/codes.ts";
import { generateOpaqueToken } from "../../src/lib/tokens/opaque-token.ts";
import {
  CHECKOUT_RL,
  __resetCheckoutRateLimits,
} from "../../src/features/checkout/lib/rate-limit.ts";
import { binanceSyncSummarySchema } from "../../src/features/checkout/lib/contract.ts";
import { __endPoolForTests } from "../../src/lib/db/pool.ts";

const hasDb = isHappyPathAvailable();
const CONTEXT_KEY = "__PLAYNEX_HEADERS_CONTEXT__";
let harnessPool: Pool | null = null;

before(async () => {
  if (!hasDb) return;
  const url = resolveTestDatabaseUrl();
  assert.ok(url);
  await ensureSchemaOnce(url);
  process.env.PLAYNEX_DB_HARNESS = "1";
  process.env.DATABASE_URL = url;
  harnessPool = await openHarnessPool(url);
  Reflect.set(globalThis, CONTEXT_KEY, {
    cookies: { get: () => undefined },
    headers: new Headers(),
  });
});

after(async () => {
  if (harnessPool) await harnessPool.end();
  delete process.env.DATABASE_URL;
  delete process.env.PLAYNEX_DB_HARNESS;
  Reflect.deleteProperty(globalThis, CONTEXT_KEY);
  await __endPoolForTests();
});

async function withEnvAsync<T>(
  vars: Record<string, string | undefined>,
  fn: () => Promise<T>,
): Promise<T> {
  const previous = new Map<string, string | undefined>();
  for (const [key, value] of Object.entries(vars)) {
    previous.set(key, process.env[key]);
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  try {
    return await fn();
  } finally {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

async function seedOrderWithPayment(
  pool: Pool,
  opts: {
    methodCode?: "binance_pay" | "qr_bob";
    status: "pending" | "confirmed" | "mismatch";
    noteCode: string | null;
    amountExpected: string;
    total?: string;
  },
): Promise<{ orderId: string; paymentId: string; token: string; publicCode: string }> {
  const { plaintext, hash } = generateOpaqueToken();
  const order = await pool.query<{ id: string; public_code: string }>(
    `INSERT INTO orders (
       user_id, guest_email, buyer_type, access_token_hash, status,
       currency, subtotal, discount_total, total, expires_at, created_ip,
       price_audience, fx_rate_to_bob
     ) VALUES (
       NULL, 'guest-route@test.local', 'guest', $1, 'pending_payment',
       'USD', $2::numeric, 0, $2::numeric, now() + interval '15 minutes', NULL,
       'client', 6.960000
     ) RETURNING id, public_code`,
    [hash, opts.total ?? "10.00"],
  );
  const orderId = order.rows[0]!.id;
  const payment = await pool.query<{ id: string }>(
    `INSERT INTO payments (
       order_id, method_code, status, currency, amount_expected, amount_received,
       amount_bob, note_code, expires_at, confirmed_at, created_at, updated_at
     ) VALUES (
       $1, $2, $3, 'USD', $4::numeric,
       CASE WHEN $3 = 'confirmed' THEN $4::numeric ELSE NULL END,
       69.60, $5, now() + interval '15 minutes',
       CASE WHEN $3 = 'confirmed' THEN now() ELSE NULL END,
       now(), now()
     ) RETURNING id`,
    [orderId, opts.methodCode ?? "binance_pay", opts.status, opts.amountExpected, opts.noteCode],
  );
  return {
    orderId,
    paymentId: payment.rows[0]!.id,
    token: plaintext,
    publicCode: order.rows[0]!.public_code,
  };
}

async function cleanupOrder(pool: Pool, orderId: string): Promise<void> {
  await pool.query(`DELETE FROM payments WHERE order_id = $1`, [orderId]);
  await pool.query(`DELETE FROM orders WHERE id = $1`, [orderId]);
}

async function resetBinanceSyncState(pool: Pool): Promise<void> {
  await pool.query(
    `UPDATE binance_sapi_sync_state
        SET last_success_at = NULL,
            last_attempt_at = NULL,
            window_started_at = NULL,
            calls_in_window = 0,
            retry_after_until = NULL,
            updated_at = now()
      WHERE id = true`,
  );
}

function postRequest(
  token: string,
  init?: { body?: string; headers?: Record<string, string> },
): { request: Request; context: { params: Promise<{ token: string }> } } {
  const request = new Request(`http://localhost/api/orders/${token}/binance/sync`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(init?.headers ?? {}),
    },
    ...(init?.body !== undefined ? { body: init.body } : {}),
  });
  return { request, context: { params: Promise.resolve({ token }) } };
}

test("S8: body estricto — inválido/campos extra/tipo incorrecto → 422; vacío es válido", async () => {
  __resetCheckoutRateLimits();
  const cases = [
    "{",
    "null",
    JSON.stringify({ manual: "true" }),
    JSON.stringify({ manual: true, extra: 1 }),
    JSON.stringify({ manual: false, status: "confirmed" }),
  ];
  for (const body of cases) {
    const { request, context } = postRequest("token-invalido", { body });
    const response = await POST(request, context);
    assert.equal(response.status, 422, body);
    assert.equal(response.headers.get("cache-control"), "no-store", body);
    const problem = await response.json();
    assert.equal(problem.code, VALIDATION_FAILED, body);
    if (body !== "{") {
      assert.ok(
        Array.isArray(problem.errors) && problem.errors.length > 0,
        `422 sin errors[]: ${body}`,
      );
    }
  }

  // Body vacío aceptado como `{ manual: false }` → pasa validación y falla auth 404.
  const empty = postRequest("token-inexistente-para-body-vacio", { body: "" });
  const emptyRes = await POST(empty.request, empty.context);
  assert.equal(emptyRes.status, 404);
  assert.equal((await emptyRes.json()).code, ORDER_NOT_FOUND);
});

test(
  "S8: token inválido/desconocido → 404 ORDER_NOT_FOUND genérico sin filtrar existencia ni PII",
  { skip: !hasDb },
  async () => {
    __resetCheckoutRateLimits();
    const token = "x".repeat(43);
    const securityLogs: string[] = [];
    const originalWarn = console.warn;
    console.warn = (...args: unknown[]) => {
      securityLogs.push(args.map(String).join(" "));
    };
    let response: Response;
    try {
      const { request, context } = postRequest(token);
      response = await POST(request, context);
    } finally {
      console.warn = originalWarn;
    }
    assert.equal(response.status, 404);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal(response.headers.get("referrer-policy"), "no-referrer");
    const text = await response.text();
    const body = JSON.parse(text);
    assert.equal(body.code, ORDER_NOT_FOUND);
    assert.equal(text.includes(token), false);
    assert.equal(text.includes("guest-route@test.local"), false);
    assert.ok(
      securityLogs.some(
        (line) =>
          line.includes('"event":"authz_denied"') &&
          line.includes('"action":"orders.binance_sync"'),
      ),
      "404 debe registrar evento de seguridad authz_denied",
    );
    assert.equal(securityLogs.join("\n").includes(token), false);
  },
);

test(
  "S8: IDOR — el token solo devuelve su pedido, nunca otro pedido/pago",
  { skip: !hasDb },
  async () => {
    __resetCheckoutRateLimits();
    const p = harnessPool!;
    await withEnvAsync(
      {
        BINANCE_SAPI_API_KEY: undefined,
        BINANCE_SAPI_API_SECRET: undefined,
        BINANCE_SAPI_BASE_URL: undefined,
        TRUST_PROXY_HOPS: undefined,
      },
      async () => {
        const a = await seedOrderWithPayment(p, {
          status: "pending",
          noteCode: "AAAAA",
          amountExpected: "10.00042",
        });
        const b = await seedOrderWithPayment(p, {
          status: "pending",
          noteCode: "BBBBB",
          amountExpected: "10.00043",
        });
        try {
          const { request, context } = postRequest(a.token, {
            body: JSON.stringify({ manual: true }),
          });
          const response = await POST(request, context);
          assert.equal(response.status, 200);
          const text = await response.text();
          const body = JSON.parse(text);
          assert.equal(body.data.payment.paymentId, a.paymentId);
          assert.equal(body.data.payment.noteCode, "AAAAA");
          assert.equal(body.data.payment.amountExpected, "10.00042");
          assert.equal(body.data.payment.status, "pending");
          assert.equal(body.data.order.publicCode, a.publicCode);
          assert.equal(text.includes(a.paymentId), true);
          assert.equal(text.includes(b.paymentId), false);
          assert.equal(text.includes(b.publicCode), false);
          // Allowlist: sin columnas internas ni PII.
          for (const forbidden of [
            "raw_confirmation",
            "failure_reason",
            "provider_ref",
            "guest_email",
            "guest-route@test.local",
            "access_token_hash",
            "amount_received",
          ]) {
            assert.equal(text.includes(forbidden), false, forbidden);
          }
          assert.ok(Array.isArray(body.data.items));
        } finally {
          await cleanupOrder(p, a.orderId);
          await cleanupOrder(p, b.orderId);
        }
      },
    );
  },
);

test(
  "S8: pago binance_pay abierto con noteCode y SAPI sin credenciales → 200 unconfigured sin red",
  { skip: !hasDb },
  async () => {
    __resetCheckoutRateLimits();
    const p = harnessPool!;
    await withEnvAsync(
      {
        BINANCE_SAPI_API_KEY: undefined,
        BINANCE_SAPI_API_SECRET: undefined,
        BINANCE_SAPI_BASE_URL: undefined,
        TRUST_PROXY_HOPS: undefined,
      },
      async () => {
        const fixture = await seedOrderWithPayment(p, {
          status: "pending",
          noteCode: "AAAAA",
          amountExpected: "10.00042",
        });
        try {
          const { request, context } = postRequest(fixture.token, {
            body: JSON.stringify({ manual: true }),
          });
          const response = await POST(request, context);
          assert.equal(response.status, 200);
          assert.equal(response.headers.get("cache-control"), "no-store");
          const body = await response.json();
          assert.deepEqual(body.data.binanceSync, {
            result: "unconfigured",
            manual: true,
          });
          assert.equal(body.data.payment.methodCode, "binance_pay");
          assert.equal(body.data.payment.status, "pending");
          assert.equal(body.data.payment.noteCode, "AAAAA");
        } finally {
          await cleanupOrder(p, fixture.orderId);
        }
      },
    );
  },
);

test(
  "S8: pago no elegible (confirmado) no llama a Binance y devuelve el estado actual",
  { skip: !hasDb },
  async () => {
    __resetCheckoutRateLimits();
    const p = harnessPool!;
    const originalFetch = globalThis.fetch;
    let fetchCalls = 0;
    globalThis.fetch = (async () => {
      fetchCalls += 1;
      throw new Error("no debe llamar a Binance");
    }) as typeof fetch;
    try {
      await withEnvAsync(
        {
          BINANCE_SAPI_API_KEY: "route-test-key",
          BINANCE_SAPI_API_SECRET: "route-test-secret",
          BINANCE_SAPI_BASE_URL: undefined,
          TRUST_PROXY_HOPS: undefined,
        },
        async () => {
          const fixture = await seedOrderWithPayment(p, {
            status: "confirmed",
            noteCode: "ABCDE",
            amountExpected: "10.00042",
          });
          try {
            const { request, context } = postRequest(fixture.token, {
              body: JSON.stringify({ manual: true }),
            });
            const response = await POST(request, context);
            assert.equal(response.status, 200);
            const body = await response.json();
            assert.equal(fetchCalls, 0);
            assert.equal(body.data.payment.status, "confirmed");
            assert.deepEqual(body.data.binanceSync, {
              result: "throttled",
              manual: true,
            });
          } finally {
            await cleanupOrder(p, fixture.orderId);
          }
        },
      );
    } finally {
      globalThis.fetch = originalFetch;
    }
  },
);

test(
  "S8: pago elegible con SAPI configurada dispara sincronización y responde synced sin secretos",
  { skip: !hasDb },
  async () => {
    __resetCheckoutRateLimits();
    const p = harnessPool!;
    const originalFetch = globalThis.fetch;
    const fetchRequests: { url: string; apiKey: string | null }[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      fetchRequests.push({
        url: String(input),
        apiKey: new Headers(init?.headers).get("X-MBX-APIKEY"),
      });
      return new Response(JSON.stringify({ code: "000000", data: [] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as typeof fetch;
    try {
      await withEnvAsync(
        {
          BINANCE_SAPI_API_KEY: "route-test-key",
          BINANCE_SAPI_API_SECRET: "route-test-secret",
          BINANCE_SAPI_BASE_URL: undefined,
          TRUST_PROXY_HOPS: undefined,
        },
        async () => {
          await resetBinanceSyncState(p);
          // El estado puede no existir aún: lo crea la corrida con ON CONFLICT.
          const fixture = await seedOrderWithPayment(p, {
            status: "pending",
            noteCode: "AAAAA",
            amountExpected: "10.00042",
          });
          try {
            const { request, context } = postRequest(fixture.token, {
              body: JSON.stringify({ manual: true }),
            });
            const response = await POST(request, context);
            assert.equal(response.status, 200);
            const text = await response.text();
            const body = JSON.parse(text);
            assert.deepEqual(body.data.binanceSync, {
              result: "synced",
              manual: true,
            });
            assert.deepEqual(
              binanceSyncSummarySchema.parse(body.data.binanceSync),
              body.data.binanceSync,
            );
            assert.equal(body.data.payment.status, "pending");
            assert.equal(fetchRequests.length, 1);
            assert.equal(fetchRequests[0]!.apiKey, "route-test-key");
            assert.equal(
              fetchRequests[0]!.url.startsWith("https://api.binance.com/sapi/v1/pay/transactions?"),
              true,
            );
            assert.equal(text.includes("route-test-key"), false);
            assert.equal(text.includes("route-test-secret"), false);
            assert.equal(text.includes("signature"), false);
          } finally {
            await cleanupOrder(p, fixture.orderId);
            await resetBinanceSyncState(p);
          }
        },
      );
    } finally {
      globalThis.fetch = originalFetch;
    }
  },
);

test(
  "S8: rate limit 30/min por hash de token + IP → 429 RATE_LIMITED con Retry-After",
  { skip: !hasDb },
  async () => {
    __resetCheckoutRateLimits();
    const token = "y".repeat(43);
    for (let i = 0; i < 30; i += 1) {
      const { request, context } = postRequest(token);
      const response = await POST(request, context);
      assert.equal(response.status, 404, `llamada ${i + 1}`);
    }
    const securityLogs: string[] = [];
    const originalWarn = console.warn;
    console.warn = (...args: unknown[]) => {
      securityLogs.push(args.map(String).join(" "));
    };
    let blocked: Response;
    try {
      const blockedReq = postRequest(token);
      blocked = await POST(blockedReq.request, blockedReq.context);
    } finally {
      console.warn = originalWarn;
    }
    assert.equal(blocked.status, 429);
    assert.equal(blocked.headers.get("cache-control"), "no-store");
    assert.equal((await blocked.json()).code, RATE_LIMITED);
    assert.ok(
      securityLogs.some(
        (line) =>
          line.includes('"event":"rate_limited"') &&
          line.includes('"action":"orders.binance_sync"'),
      ),
      "429 debe registrar evento de seguridad rate_limited",
    );
    const retryAfter = Number(blocked.headers.get("retry-after"));
    assert.ok(Number.isInteger(retryAfter) && retryAfter > 0);

    // Otro token (mismo IP) no comparte la ventana.
    const other = postRequest("z".repeat(43));
    const otherRes = await POST(other.request, other.context);
    assert.equal(otherRes.status, 404);

    // Regla: límite 30/min y clave separada por hash de token e IP.
    const ruleA = CHECKOUT_RL.binanceSync("hash-a", "198.51.100.1");
    const ruleB = CHECKOUT_RL.binanceSync("hash-b", "198.51.100.1");
    const ruleC = CHECKOUT_RL.binanceSync("hash-a", "198.51.100.2");
    assert.equal(ruleA.limit, 30);
    assert.equal(ruleA.windowMs, 60_000);
    assert.notEqual(ruleA.key, ruleB.key);
    assert.notEqual(ruleA.key, ruleC.key);
    assert.equal(ruleA.key, "checkout:binance-sync:hash-a:198.51.100.1");
  },
);

test("S8: módulo de ruta exporta runtime nodejs y dynamic force-dynamic", async () => {
  const route = await import("../../src/app/api/orders/[token]/binance/sync/route.ts");
  assert.equal(route.runtime, "nodejs");
  assert.equal(route.dynamic, "force-dynamic");
});
