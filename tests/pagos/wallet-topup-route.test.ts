/**
 * T5 — ruta `POST /api/wallet/topups/[token]/binance/sync`: token como única
 * autorización (404 genérico), body estricto, rate limit 30/min por hash de
 * token + IP, disparo condicional de SAPI, `error` sigue HTTP 200 y allowlist
 * sin secretos/PII/`raw_confirmation`.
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
import { POST } from "../../src/app/api/wallet/topups/[token]/binance/sync/route.ts";
import {
  RATE_LIMITED,
  VALIDATION_FAILED,
  WALLET_TOPUP_NOT_FOUND,
} from "../../src/lib/errors/codes.ts";
import { generateOpaqueToken } from "../../src/lib/tokens/opaque-token.ts";
import {
  CHECKOUT_RL,
  __resetCheckoutRateLimits,
} from "../../src/features/checkout/lib/rate-limit.ts";
import { __endPoolForTests } from "../../src/lib/db/pool.ts";

const hasDb = isHappyPathAvailable();
let harnessPool: Pool | null = null;

before(async () => {
  if (!hasDb) return;
  const url = resolveTestDatabaseUrl();
  assert.ok(url);
  await ensureSchemaOnce(url);
  process.env.PLAYNEX_DB_HARNESS = "1";
  process.env.DATABASE_URL = url;
  harnessPool = await openHarnessPool(url);
});

after(async () => {
  if (harnessPool) await harnessPool.end();
  delete process.env.DATABASE_URL;
  delete process.env.PLAYNEX_DB_HARNESS;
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

async function resetBinanceSyncState(pool: Pool): Promise<void> {
  await pool.query(
    `INSERT INTO binance_sapi_sync_state (id) VALUES (true)
     ON CONFLICT (id) DO NOTHING`,
  );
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

type SeededTopup = {
  userId: string;
  topupId: string;
  email: string;
  token: string;
  tokenHashHex: string;
  noteCode: string;
  providerRef: string | null;
};

async function seedTopup(
  pool: Pool,
  opts?: {
    status?: "created" | "pending" | "confirmed" | "late_confirmed" | "review" | "mismatch";
    amountBob?: string;
    amountUsdtExpected?: string;
    noteCode?: string;
    createdIp?: string;
    providerRef?: string;
  },
): Promise<SeededTopup> {
  const status = opts?.status ?? "created";
  const email = `wt-route-${Math.random().toString(36).slice(2, 10)}@test.local`;
  const createdIp = opts?.createdIp ?? "203.0.113.77";
  const providerRef = opts?.providerRef ?? (status === "confirmed" || status === "late_confirmed" ? "binance-tx-secret-123" : null);
  const noteCode = opts?.noteCode ?? "AAAAA";
  const rawConfirmation = {
    mode: "fixed_qr",
    version: 1,
    publicId: "payments/topup-route-qr",
    format: "png",
    sha256: "a".repeat(64),
    internalSecret: "raw-confirmation-secret",
  };

  const user = await pool.query<{ id: string }>(
    `INSERT INTO users (email, password_hash, role)
     VALUES ($1, 'x', 'customer')
     RETURNING id`,
    [email],
  );
  const userId = user.rows[0]!.id;
  const issued = generateOpaqueToken();
  const tokenHashHex = issued.hash.toString("hex");

  const inserted = await pool.query<{ id: string }>(
    `INSERT INTO wallet_topups (
       user_id, amount_bob, base_usdt, amount_usdt_expected, fx_rate_to_bob,
       note_code, status, provider_ref, token_hash, raw_confirmation,
       failure_reason, review_reason, created_ip, expires_at, confirmed_at, created_at
     ) VALUES (
       $1, $2::numeric, 14.37, $3::numeric, 6.960000,
       $4, $5, $6, $7, $8::jsonb,
       CASE WHEN $5 = 'mismatch' THEN 'PAYMENT_NOTE_MISMATCH' ELSE NULL END,
       CASE WHEN $5 = 'review' THEN 'MANUAL_REVIEW' ELSE NULL END,
       $9::inet, now() + interval '15 minutes',
       CASE WHEN $5 = 'confirmed' THEN now() ELSE NULL END,
       now()
     )
     RETURNING id`,
    [
      userId,
      opts?.amountBob ?? "100.00",
      opts?.amountUsdtExpected ?? "14.37042",
      noteCode,
      status,
      providerRef,
      tokenHashHex,
      JSON.stringify(rawConfirmation),
      createdIp,
    ],
  );

  return {
    userId,
    topupId: inserted.rows[0]!.id,
    email,
    token: issued.plaintext,
    tokenHashHex,
    noteCode,
    providerRef,
  };
}

async function cleanupTopups(pool: Pool, rows: SeededTopup[]): Promise<void> {
  for (const row of rows) {
    await pool.query(`DELETE FROM wallet_topups WHERE id = $1`, [row.topupId]);
    await pool.query(`DELETE FROM users WHERE id = $1`, [row.userId]);
  }
}

function postRequest(
  token: string,
  init?: { body?: string; headers?: Record<string, string> },
): { request: Request; context: { params: Promise<{ token: string }> } } {
  const request = new Request(`http://localhost/api/wallet/topups/${token}/binance/sync`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(init?.headers ?? {}),
    },
    ...(init?.body !== undefined ? { body: init.body } : {}),
  });
  return { request, context: { params: Promise.resolve({ token }) } };
}

const SAPI_OFF = {
  BINANCE_SAPI_API_KEY: undefined,
  BINANCE_SAPI_API_SECRET: undefined,
  BINANCE_SAPI_BASE_URL: undefined,
  TRUST_PROXY_HOPS: undefined,
  CLOUDINARY_CLOUD_NAME: "demo-cloud",
};
const SAPI_ON = {
  BINANCE_SAPI_API_KEY: "route-test-key",
  BINANCE_SAPI_API_SECRET: "route-test-secret",
  BINANCE_SAPI_BASE_URL: undefined,
  TRUST_PROXY_HOPS: undefined,
  CLOUDINARY_CLOUD_NAME: "demo-cloud",
};

test("T5: body estricto — JSON inválido/campos extra/tipo incorrecto → 422 VALIDATION_FAILED con errors[]", async () => {
  const cases = [
    "{",
    "null",
    JSON.stringify({ manual: "true" }),
    JSON.stringify({ manual: true, extra: 1 }),
    JSON.stringify({ manual: false, userId: "00000000-0000-0000-0000-000000000000" }),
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
});

test(
  "T5: body vacío es válido y token desconocido → 404 WALLET_TOPUP_NOT_FOUND genérico sin filtrar existencia",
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
      const { request, context } = postRequest(token, { body: "" });
      response = await POST(request, context);
    } finally {
      console.warn = originalWarn;
    }
    assert.equal(response.status, 404);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal(response.headers.get("referrer-policy"), "no-referrer");
    const text = await response.text();
    const body = JSON.parse(text);
    assert.equal(body.code, WALLET_TOPUP_NOT_FOUND);
    assert.equal(text.includes(token), false);
    assert.ok(
      securityLogs.some(
        (line) =>
          line.includes('"event":"authz_denied"') &&
          line.includes('"action":"wallet_topups.binance_sync"'),
      ),
      "404 debe registrar evento de seguridad authz_denied",
    );
    assert.equal(securityLogs.join("\n").includes(token), false);
  },
);

test(
  "T5: 200 allowlist — solo devuelve la recarga del token, sin secretos/PII/raw_confirmation",
  { skip: !hasDb },
  async () => {
    __resetCheckoutRateLimits();
    const p = harnessPool!;
    await withEnvAsync(SAPI_OFF, async () => {
      const a = await seedTopup(p, {
        status: "created",
        amountBob: "100.00",
        amountUsdtExpected: "14.37042",
        noteCode: "AAAAA",
        createdIp: "203.0.113.77",
      });
      const b = await seedTopup(p, {
        status: "created",
        amountBob: "50.00",
        amountUsdtExpected: "7.18001",
        noteCode: "BBBBB",
        createdIp: "203.0.113.78",
      });
      try {
        const { request, context } = postRequest(a.token, {
          body: JSON.stringify({ manual: true }),
        });
        const response = await POST(request, context);
        assert.equal(response.status, 200);
        assert.equal(response.headers.get("cache-control"), "no-store");
        assert.equal(response.headers.get("referrer-policy"), "no-referrer");
        assert.ok(response.headers.get("x-correlation-id"));
        const text = await response.text();
        const body = JSON.parse(text);
        assert.equal(body.data.topup.status, "created");
        assert.equal(body.data.topup.amountBob, "100.00");
        assert.equal(body.data.topup.amountUsdtExpected, "14.37042");
        assert.equal(body.data.topup.noteCode, "AAAAA");
        assert.equal(body.data.topup.fixedQr.publicId, "payments/topup-route-qr");
        assert.equal(body.data.topup.fixedQr.src.startsWith("https://res.cloudinary.com/demo-cloud/"), true);
        assert.deepEqual(body.data.binanceSync, {
          result: "unconfigured",
          manual: true,
        });

        assert.equal(text.includes(b.topupId), false);
        assert.equal(text.includes(b.email), false);
        assert.equal(text.includes(b.noteCode), false);
        for (const forbidden of [
          "raw_confirmation",
          "raw-confirmation-secret",
          "internalSecret",
          "created_ip",
          "createdIp",
          "203.0.113.77",
          "token_hash",
          "tokenHash",
          a.email,
          a.token,
          a.tokenHashHex,
          "provider_ref",
          "providerRef",
          "route-test-key",
          "route-test-secret",
        ]) {
          assert.equal(text.includes(forbidden), false, forbidden);
        }
      } finally {
        await cleanupTopups(p, [a, b]);
      }
    });
  },
);

test(
  "T5: recarga confirmada no dispara SAPI y devuelve el estado actual",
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
      await withEnvAsync(SAPI_ON, async () => {
        const fixture = await seedTopup(p, {
          status: "confirmed",
          noteCode: "ABCDE",
          amountBob: "100.00",
          amountUsdtExpected: "14.37042",
        });
        try {
          const { request, context } = postRequest(fixture.token, {
            body: JSON.stringify({ manual: true }),
          });
          const response = await POST(request, context);
          assert.equal(response.status, 200);
          const text = await response.text();
          const body = JSON.parse(text);
          assert.equal(fetchCalls, 0);
          assert.equal(body.data.topup.status, "confirmed");
          assert.deepEqual(body.data.binanceSync, {
            result: "throttled",
            manual: true,
          });
          assert.equal(text.includes(fixture.providerRef!), false);
          assert.equal(text.includes("raw-confirmation-secret"), false);
        } finally {
          await cleanupTopups(p, [fixture]);
        }
      });
    } finally {
      globalThis.fetch = originalFetch;
    }
  },
);

test(
  "T5: recarga elegible con SAPI configurada sincroniza y responde synced manual:true",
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
      await withEnvAsync(SAPI_ON, async () => {
        await resetBinanceSyncState(p);
        const fixture = await seedTopup(p, {
          status: "pending",
          noteCode: "AAAAA",
          amountBob: "100.00",
          amountUsdtExpected: "14.37042",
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
          assert.equal(body.data.topup.status, "pending");
          assert.equal(fetchRequests.length, 1);
          assert.equal(fetchRequests[0]!.apiKey, "route-test-key");
          assert.equal(
            fetchRequests[0]!.url.startsWith("https://api.binance.com/sapi/v1/pay/transactions?"),
            true,
          );
          assert.equal(text.includes("route-test-key"), false);
          assert.equal(text.includes("route-test-secret"), false);
          assert.equal(text.includes("signature"), false);
          assert.equal(text.includes("binance-tx-secret-123"), false);
        } finally {
          await cleanupTopups(p, [fixture]);
          await resetBinanceSyncState(p);
        }
      });
    } finally {
      globalThis.fetch = originalFetch;
    }
  },
);

test(
  "T5: error de SAPI sigue HTTP 200 con binanceSync.result='error' (el poll sigue vivo)",
  { skip: !hasDb },
  async () => {
    __resetCheckoutRateLimits();
    const p = harnessPool!;
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ code: -1000, msg: "upstream boom" }), {
        status: 500,
        headers: { "content-type": "application/json" },
      })) as typeof fetch;
    try {
      await withEnvAsync(SAPI_ON, async () => {
        await resetBinanceSyncState(p);
        const fixture = await seedTopup(p, {
          status: "created",
          noteCode: "AAAAA",
        });
        try {
          const { request, context } = postRequest(fixture.token, {
            body: JSON.stringify({ manual: true }),
          });
          const response = await POST(request, context);
          assert.equal(response.status, 200);
          const body = await response.json();
          assert.deepEqual(body.data.binanceSync, {
            result: "error",
            manual: true,
          });
          assert.equal(body.data.topup.status, "created");
        } finally {
          await cleanupTopups(p, [fixture]);
          await resetBinanceSyncState(p);
        }
      });
    } finally {
      globalThis.fetch = originalFetch;
    }
  },
);

test(
  "T5: rate limit 30/min por hash de token + IP → 429 RATE_LIMITED con Retry-After y log rate_limited",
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
    const retryAfter = Number(blocked.headers.get("retry-after"));
    assert.ok(Number.isInteger(retryAfter) && retryAfter > 0);
    assert.ok(
      securityLogs.some(
        (line) =>
          line.includes('"event":"rate_limited"') &&
          line.includes('"action":"wallet_topups.binance_sync"'),
      ),
      "429 debe registrar evento de seguridad rate_limited",
    );

    const other = postRequest("z".repeat(43));
    const otherRes = await POST(other.request, other.context);
    assert.equal(otherRes.status, 404);

    const ruleA = CHECKOUT_RL.binanceSync("hash-a", "198.51.100.1");
    const ruleB = CHECKOUT_RL.binanceSync("hash-b", "198.51.100.1");
    const ruleC = CHECKOUT_RL.binanceSync("hash-a", "198.51.100.2");
    assert.equal(ruleA.limit, 30);
    assert.equal(ruleA.windowMs, 60_000);
    assert.notEqual(ruleA.key, ruleB.key);
    assert.notEqual(ruleA.key, ruleC.key);
  },
);

test("T5: módulo de ruta exporta runtime nodejs y dynamic force-dynamic", async () => {
  const route = await import("../../src/app/api/wallet/topups/[token]/binance/sync/route.ts");
  assert.equal(route.runtime, "nodejs");
  assert.equal(route.dynamic, "force-dynamic");
});
