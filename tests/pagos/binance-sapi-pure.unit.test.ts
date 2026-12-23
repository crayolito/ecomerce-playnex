/**
 * Binance SAPI (cobro único) — módulos puros: monto único, código de nota,
 * configuración fail-closed, firma HMAC y parseo defensivo del cliente.
 */
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { test } from "node:test";
import {
  BINANCE_NOTE_CODE_ALPHABET,
  addUniqueAmountSuffix,
  generateNoteCode,
  isValidNoteCode,
  pickUniqueAmountSuffix,
  suffixFromUniqueAmount,
} from "../../src/features/payments/lib/binance-sapi-amount.ts";
import {
  BINANCE_SAPI_DEFAULT_BASE_URL,
  isAllowedBinanceSapiBaseUrl,
  isBinanceSapiConfigured,
  loadBinanceSapiConfig,
} from "../../src/features/payments/lib/binance-sapi-config.ts";
import {
  BinanceSapiError,
  createBinanceSapiClient,
  parseBinanceSapiPage,
  parseBinanceSapiTransaction,
  signBinanceSapiQuery,
} from "../../src/features/payments/lib/binance-sapi-client.ts";
import {
  isPositiveDecimal,
  normalizeExpectedAmount,
} from "../../src/features/payments/lib/payment-amount.ts";

// --- payment-amount --------------------------------------------------------

test("normalizeExpectedAmount: quita ceros sobrantes y deja mínimo 2 decimales", () => {
  assert.equal(normalizeExpectedAmount("12.50000000"), "12.50");
  assert.equal(normalizeExpectedAmount("10.00371000"), "10.00371");
  assert.equal(normalizeExpectedAmount("10.00999000"), "10.00999");
  assert.equal(normalizeExpectedAmount("12"), "12.00");
  assert.equal(normalizeExpectedAmount(" 12.5 "), "12.50");
  assert.equal(normalizeExpectedAmount("12.000"), "12.00");
  assert.equal(normalizeExpectedAmount("0.00001000"), "0.00001");
  assert.throws(() => normalizeExpectedAmount("-1.00"));
  assert.throws(() => normalizeExpectedAmount("abc"));
  assert.throws(() => normalizeExpectedAmount("1e2"));
});

test("isPositiveDecimal: solo strings decimales > 0 sin signo", () => {
  assert.equal(isPositiveDecimal("10.00371"), true);
  assert.equal(isPositiveDecimal("0.01"), true);
  assert.equal(isPositiveDecimal("0.00000"), false);
  assert.equal(isPositiveDecimal("0"), false);
  assert.equal(isPositiveDecimal("-10.00"), false);
  assert.equal(isPositiveDecimal("+10.00"), false);
  assert.equal(isPositiveDecimal("1e2"), false);
  assert.equal(isPositiveDecimal("10,00"), false);
  assert.equal(isPositiveDecimal(10), false);
  assert.equal(isPositiveDecimal(null), false);
  assert.equal(isPositiveDecimal(""), false);
});

// --- monto único -----------------------------------------------------------

test("addUniqueAmountSuffix: 3 decimales extra, 5 en total", () => {
  assert.equal(addUniqueAmountSuffix("10.00", 371), "10.00371");
  assert.equal(addUniqueAmountSuffix("10.00", 1), "10.00001");
  assert.equal(addUniqueAmountSuffix("10.00", 999), "10.00999");
  assert.equal(addUniqueAmountSuffix("10", 5), "10.00005");
  assert.equal(addUniqueAmountSuffix("10.5", 5), "10.50005");
  assert.equal(addUniqueAmountSuffix("0.01", 1), "0.01001");
  assert.equal(addUniqueAmountSuffix("69.60", 123), "69.60123");
  assert.equal(addUniqueAmountSuffix("999999.99", 999), "999999.99999");
  // nunca float: 0.10 + 0.00007 no arrastra error binario
  assert.equal(addUniqueAmountSuffix("0.10", 7), "0.10007");
  assert.equal(addUniqueAmountSuffix("1.15", 15), "1.15015");
});

test("addUniqueAmountSuffix: sufijo fuera de 1..999 o base inválida lanza", () => {
  for (const bad of [0, 1000, -1, 1.5, Number.NaN]) {
    assert.throws(() => addUniqueAmountSuffix("10.00", bad), String(bad));
  }
  for (const bad of ["", "10.001", "-10.00", "1e2", "abc"]) {
    assert.throws(
      () => addUniqueAmountSuffix(bad, 1),
      /invalid base amount/,
      bad,
    );
  }
  assert.equal(addUniqueAmountSuffix(" 10.00 ", 1), "10.00001");
});

test("suffixFromUniqueAmount: inverso exacto y rechazo de ajenos", () => {
  for (const base of ["10.00", "0.01", "123.45", "999999.99"]) {
    for (const suffix of [1, 2, 370, 999]) {
      const amount = addUniqueAmountSuffix(base, suffix);
      assert.equal(suffixFromUniqueAmount(base, amount), suffix, `${base} ${amount}`);
      assert.equal(
        suffixFromUniqueAmount(base, `${amount}000000`),
        suffix,
        `${base} ${amount} con ceros de BD`,
      );
    }
  }
  // Precio base exacto (sin sufijo) no pertenece al rango 1..999.
  assert.equal(suffixFromUniqueAmount("10.00", "10.00000"), null);
  assert.equal(suffixFromUniqueAmount("10.00", "10.00"), null);
  assert.equal(suffixFromUniqueAmount("10.00", "10.01000"), null);
  assert.equal(suffixFromUniqueAmount("10.00", "10.00100"), 100);
  assert.equal(suffixFromUniqueAmount("10.00", "9.99999"), null);
  assert.equal(suffixFromUniqueAmount("10.00", "abc"), null);
  assert.equal(suffixFromUniqueAmount("abc", "10.00371"), null);
  // otra base: 10.00371 también es 9.99 + .01371? no: 9.99 base no tiene 5 decimales
  assert.equal(suffixFromUniqueAmount("9.99", "10.00371"), null);
});

test("pickUniqueAmountSuffix: respeta usados y sondea circularmente", () => {
  const empty = new Set<number>();
  const first = pickUniqueAmountSuffix(empty, () => 0);
  assert.equal(first, 1);
  assert.equal(pickUniqueAmountSuffix(new Set([1]), () => 0), 2);
  assert.equal(pickUniqueAmountSuffix(new Set([1, 2]), () => 0), 3);
  // arranca en start+1 y si está ocupado sigue circularmente
  assert.equal(pickUniqueAmountSuffix(new Set([999]), () => 998), 1);
  assert.equal(pickUniqueAmountSuffix(new Set([1, 999]), () => 998), 2);
  // no reutiliza ninguno de los 998 ocupados
  const used = new Set<number>();
  for (let s = 1; s <= 998; s += 1) used.add(s);
  assert.equal(pickUniqueAmountSuffix(used, () => 0), 999);
  // los 999 ocupados → null
  const all = new Set<number>();
  for (let s = 1; s <= 999; s += 1) all.add(s);
  assert.equal(pickUniqueAmountSuffix(all, () => 0), null);
  // el RNG se usa una sola vez (no reintenta al azar)
  let calls = 0;
  pickUniqueAmountSuffix(new Set([1, 2, 3]), () => {
    calls += 1;
    return 0;
  });
  assert.equal(calls, 1);
});

test("pickUniqueAmountSuffix: nunca colisiona en 999 elecciones consecutivas", () => {
  const used = new Set<number>();
  for (let i = 0; i < 999; i += 1) {
    const suffix = pickUniqueAmountSuffix(used, () => (i * 397) % 999);
    assert.ok(suffix !== null);
    assert.equal(used.has(suffix), false, `repetido ${suffix}`);
    assert.ok(suffix >= 1 && suffix <= 999);
    used.add(suffix);
  }
  assert.equal(used.size, 999);
  assert.equal(pickUniqueAmountSuffix(used, () => 0), null);
});

// --- código de nota --------------------------------------------------------

test("generateNoteCode: 5 chars del alfabeto exacto, sin ambiguos", () => {
  assert.equal(BINANCE_NOTE_CODE_ALPHABET, "ABCDEFGHJKMNPQRSTVWXYZ23456789");
  assert.equal(BINANCE_NOTE_CODE_ALPHABET.length, 30);
  for (const forbidden of ["I", "L", "O", "U", "0", "1"]) {
    assert.equal(BINANCE_NOTE_CODE_ALPHABET.includes(forbidden), false, forbidden);
  }
  // índices deterministas: cubre primero, último y todo el alfabeto
  assert.equal(generateNoteCode(() => 0), "AAAAA");
  assert.equal(generateNoteCode(() => 29), "99999");
  const letters = BINANCE_NOTE_CODE_ALPHABET.split("").map((_, i) => () => i);
  assert.equal(generateNoteCode(letters[0]!), "AAAAA");
  assert.equal(generateNoteCode(() => 13), "QQQQQ");
  for (let i = 0; i < 200; i += 1) {
    const code = generateNoteCode();
    assert.equal(isValidNoteCode(code), true, code);
    assert.match(code, /^[ABCDEFGHJKMNPQRSTVWXYZ23456789]{5}$/);
  }
  // índice inválido → lanza (no sesga ni devuelve undefined)
  assert.throws(() => generateNoteCode(() => 30));
  assert.throws(() => generateNoteCode(() => -1));
});

test("isValidNoteCode: formato exacto (DB check)", () => {
  assert.equal(isValidNoteCode("ABCDE"), true);
  assert.equal(isValidNoteCode("23456"), true);
  assert.equal(isValidNoteCode("ABCD"), false);
  assert.equal(isValidNoteCode("ABCDEF"), false);
  assert.equal(isValidNoteCode("ABCD1"), false);
  assert.equal(isValidNoteCode("ABCDI"), false);
  assert.equal(isValidNoteCode("ABCDO"), false);
  assert.equal(isValidNoteCode("abcde"), false);
  assert.equal(isValidNoteCode(" ABCD"), false);
  assert.equal(isValidNoteCode(null), false);
  assert.equal(isValidNoteCode(12345), false);
});

// --- config SAPI -----------------------------------------------------------

test("monto/código: validaciones de borde y RNG inválido", () => {
  assert.equal(suffixFromUniqueAmount(" 10.00 ", " 10.00371 "), 371);
  assert.equal(suffixFromUniqueAmount("abc", "10.00371"), null);
  assert.equal(suffixFromUniqueAmount("10.00", "abc"), null);
  assert.equal(suffixFromUniqueAmount("10.00", "10.00371"), 371);

  // Con los 999 lugares ocupados no se llama al RNG.
  const all = new Set<number>();
  for (let s = 1; s <= 999; s += 1) all.add(s);
  let rngCalls = 0;
  assert.equal(
    pickUniqueAmountSuffix(all, () => {
      rngCalls += 1;
      return 0;
    }),
    null,
  );
  assert.equal(rngCalls, 0);

  for (const badStart of [-1, 999, 1000, 1.5, Number.NaN]) {
    assert.throws(
      () => pickUniqueAmountSuffix(new Set(), () => badStart),
      /invalid random start/,
      String(badStart),
    );
  }
  for (const badIndex of [-1, 32, 1.5, Number.NaN]) {
    assert.throws(
      () => generateNoteCode(() => badIndex),
      /invalid random index/,
      String(badIndex),
    );
  }
});

test("loadBinanceSapiConfig: fail-closed sin credenciales o URL no permitida", () => {
  assert.equal(loadBinanceSapiConfig({}), null);
  assert.equal(loadBinanceSapiConfig({ BINANCE_SAPI_API_KEY: "k" }), null);
  assert.equal(loadBinanceSapiConfig({ BINANCE_SAPI_API_SECRET: "s" }), null);
  assert.equal(
    loadBinanceSapiConfig({ BINANCE_SAPI_API_KEY: "  ", BINANCE_SAPI_API_SECRET: "s" }),
    null,
  );
  // URL por defecto
  const ok = loadBinanceSapiConfig({
    BINANCE_SAPI_API_KEY: " key ",
    BINANCE_SAPI_API_SECRET: " secret ",
  });
  assert.deepEqual(ok, {
    apiKey: "key",
    apiSecret: "secret",
    baseUrl: BINANCE_SAPI_DEFAULT_BASE_URL,
    timeoutMs: 10_000,
  });
  // URL explícita válida con barra final
  const explicit = loadBinanceSapiConfig({
    BINANCE_SAPI_API_KEY: "k",
    BINANCE_SAPI_API_SECRET: "s",
    BINANCE_SAPI_BASE_URL: "https://api.binance.com/",
  });
  assert.equal(explicit?.baseUrl, "https://api.binance.com");
  // HTTP, credenciales en URL, query, ruta, puerto raro → null
  for (const bad of [
    "http://api.binance.com",
    "https://user:pass@api.binance.com",
    "https://api.binance.com?x=1",
    "https://api.binance.com/sapi",
    "https://api.binance.com:8443",
    "ftp://api.binance.com",
    "not a url",
  ]) {
    assert.equal(isAllowedBinanceSapiBaseUrl(bad), false, bad);
    assert.equal(
      loadBinanceSapiConfig({
        BINANCE_SAPI_API_KEY: "k",
        BINANCE_SAPI_API_SECRET: "s",
        BINANCE_SAPI_BASE_URL: bad,
      }),
      null,
      bad,
    );
  }
  // Cada componente no permitido por separado.
  for (const bad of [
    "https://user@api.binance.com",
    "https://:pass@api.binance.com",
    "https://api.binance.com#frag",
  ]) {
    assert.equal(isAllowedBinanceSapiBaseUrl(bad), false, bad);
  }
  // URL con espacios se recorta antes de validar.
  const spaced = loadBinanceSapiConfig({
    BINANCE_SAPI_API_KEY: "k",
    BINANCE_SAPI_API_SECRET: "s",
    BINANCE_SAPI_BASE_URL: "  https://api.binance.com/  ",
  });
  assert.equal(spaced?.baseUrl, "https://api.binance.com");
  // isBinanceSapiConfigured refleja la carga fail-closed.
  assert.equal(
    isBinanceSapiConfigured({ BINANCE_SAPI_API_KEY: "k", BINANCE_SAPI_API_SECRET: "s" }),
    true,
  );
  assert.equal(isBinanceSapiConfigured({}), false);
  assert.equal(isBinanceSapiConfigured({ BINANCE_SAPI_API_KEY: "k" }), false);
  assert.equal(
    isBinanceSapiConfigured({
      BINANCE_SAPI_API_KEY: "k",
      BINANCE_SAPI_API_SECRET: "s",
      BINANCE_SAPI_BASE_URL: "http://api.binance.com",
    }),
    false,
  );
});

// --- firma y cliente HTTP --------------------------------------------------

const CONFIG = {
  apiKey: "test-key",
  apiSecret: "test-secret",
  baseUrl: "https://api.binance.com",
  timeoutMs: 50,
};

function jsonResponse(body: unknown, status = 200, headers?: Record<string, string>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...(headers ?? {}) },
  });
}

test("signBinanceSapiQuery: HMAC-SHA256 hex del query exacto", () => {
  const query = "startTime=1&endTime=2&limit=100&recvWindow=10000&timestamp=3";
  const expected = createHmac("sha256", "secret").update(query, "utf8").digest("hex");
  assert.equal(signBinanceSapiQuery("secret", query), expected);
  assert.match(expected, /^[0-9a-f]{64}$/);
  assert.notEqual(signBinanceSapiQuery("secret", query), signBinanceSapiQuery("other", query));
  assert.notEqual(signBinanceSapiQuery("secret", `${query}x`), expected);
});

test("cliente: GET firmado a /sapi/v1/pay/transactions con header API key", async () => {
  let capturedUrl = "";
  let capturedInit: RequestInit | undefined;
  const client = createBinanceSapiClient(CONFIG, {
    clock: { now: () => new Date(1_700_000_000_000) },
    fetchImpl: async (url, init) => {
      capturedUrl = String(url);
      capturedInit = init;
      return jsonResponse({
        code: "000000",
        message: null,
        data: [
          {
            orderType: "C2C",
            transactionId: "123456",
            transactionTime: 1_699_999_000_000,
            amount: "10.00371",
            currency: "USDT",
            note: "ABCDE",
            orderId: 987,
          },
        ],
        total: 1,
        success: true,
      });
    },
  });

  const page = await client.getPayTransactions({
    startTime: 1_699_900_000_000,
    endTime: 1_700_000_000_000,
  });

  const url = new URL(capturedUrl);
  assert.equal(url.origin, "https://api.binance.com");
  assert.equal(url.pathname, "/sapi/v1/pay/transactions");
  assert.equal(url.searchParams.get("startTime"), "1699900000000");
  assert.equal(url.searchParams.get("endTime"), "1700000000000");
  assert.equal(url.searchParams.get("limit"), "100");
  assert.equal(url.searchParams.get("recvWindow"), "10000");
  assert.equal(url.searchParams.get("timestamp"), "1700000000000");
  const signature = url.searchParams.get("signature");
  const queryWithoutSignature = url.search.slice(1).replace(/&signature=[0-9a-f]+$/, "");
  assert.equal(
    signature,
    createHmac("sha256", "test-secret").update(queryWithoutSignature, "utf8").digest("hex"),
  );
  // la API key va en header, nunca en la URL
  assert.equal(capturedUrl.includes("test-key"), false);
  assert.equal((capturedInit?.headers as Record<string, string>)["X-MBX-APIKEY"], "test-key");
  assert.equal(capturedInit?.method, "GET");

  assert.equal(page.rawCount, 1);
  assert.equal(page.invalidCount, 0);
  assert.deepEqual(page.transactions[0], {
    transactionId: "123456",
    transactionTime: 1_699_999_000_000,
    amount: "10.00371",
    currency: "USDT",
    note: "ABCDE",
    orderId: "987",
    orderType: "C2C",
  });
});

test("cliente: validación de inputs de rango/limit (sin llamar a fetch)", async () => {
  let called = false;
  const client = createBinanceSapiClient(CONFIG, {
    fetchImpl: async () => {
      called = true;
      return jsonResponse({});
    },
    clock: { now: () => new Date(1_700_000_000_000) },
  });
  const badInputs = [
    { startTime: 0, endTime: 10 },
    { startTime: 10, endTime: 5 },
    { startTime: 1, endTime: 10, limit: 0 },
    { startTime: 1, endTime: 10, limit: 101 },
    { startTime: 1.5, endTime: 10 },
  ];
  for (const input of badInputs) {
    await assert.rejects(() => client.getPayTransactions(input));
  }
  await assert.rejects(() =>
    client.getPayTransactions({
      startTime: 1,
      endTime: 1 + 90 * 24 * 60 * 60 * 1000 + 1,
    }),
  );
  assert.equal(called, false);
});

test("cliente: mapea timeout, red, HTTP con Retry-After y JSON inválido", async () => {
  const clock = { now: () => new Date(1_700_000_000_000) };
  const range = { startTime: 1_699_900_000_000, endTime: 1_700_000_000_000 };

  // timeout
  const timeoutClient = createBinanceSapiClient(
    { ...CONFIG, timeoutMs: 10 },
    {
      clock,
      fetchImpl: (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
        }),
    },
  );
  await assert.rejects(
    () => timeoutClient.getPayTransactions(range),
    (err: unknown) => err instanceof BinanceSapiError && err.kind === "timeout",
  );

  // timeout durante la lectura del body (headers llegaron, el cuerpo no)
  const bodyTimeoutClient = createBinanceSapiClient(
    { ...CONFIG, timeoutMs: 10 },
    {
      clock,
      fetchImpl: (_url, init) =>
        Promise.resolve({
          ok: true,
          headers: new Headers(),
          json: () =>
            new Promise<unknown>((_resolve, reject) => {
              init?.signal?.addEventListener("abort", () => {
                reject(new Error("aborted body"));
              });
            }),
        } as unknown as Response),
    },
  );
  await assert.rejects(
    () => bodyTimeoutClient.getPayTransactions(range),
    (err: unknown) => err instanceof BinanceSapiError && err.kind === "timeout",
  );

  // red
  const networkClient = createBinanceSapiClient(CONFIG, {
    clock,
    fetchImpl: async () => {
      throw new Error("ECONNRESET");
    },
  });
  await assert.rejects(
    () => networkClient.getPayTransactions(range),
    (err: unknown) => err instanceof BinanceSapiError && err.kind === "network",
  );

  // HTTP con Retry-After
  const httpClient = createBinanceSapiClient(CONFIG, {
    clock,
    fetchImpl: async () =>
      jsonResponse({ code: -1003, msg: "too many" }, 429, { "retry-after": "7" }),
  });
  await assert.rejects(
    () => httpClient.getPayTransactions(range),
    (err: unknown) => {
      assert.ok(err instanceof BinanceSapiError);
      assert.equal(err.kind, "http");
      assert.equal(err.status, 429);
      assert.equal(err.retryAfterSeconds, 7);
      assert.equal(err.message.includes("test-key"), false);
      return true;
    },
  );

  // JSON inválido
  const badJsonClient = createBinanceSapiClient(CONFIG, {
    clock,
    fetchImpl: async () => new Response("<html>oops</html>", { status: 200 }),
  });
  await assert.rejects(
    () => badJsonClient.getPayTransactions(range),
    (err: unknown) => err instanceof BinanceSapiError && err.kind === "invalid_response",
  );
});

test("parseBinanceSapiPage: envelope y allowlist defensiva", () => {
  // code != 000000 → error api (solo código numérico expuesto)
  assert.throws(
    () => parseBinanceSapiPage({ code: "-1003", msg: "x", data: null }),
    (err: unknown) =>
      err instanceof BinanceSapiError &&
      err.kind === "api" &&
      err.apiCode === "-1003",
  );
  // code no numérico → apiCode null
  assert.throws(
    () => parseBinanceSapiPage({ code: "weird", msg: "x" }),
    (err: unknown) => err instanceof BinanceSapiError && err.apiCode === null,
  );
  assert.throws(
    () => parseBinanceSapiPage({ code: "000000", data: {} }),
    (err: unknown) => err instanceof BinanceSapiError && err.kind === "invalid_response",
  );
  assert.throws(
    () => parseBinanceSapiPage({ code: "000000", success: false, data: [] }),
    (err: unknown) => err instanceof BinanceSapiError && err.kind === "invalid_response",
  );
  assert.throws(() => parseBinanceSapiPage(null));
  assert.throws(() => parseBinanceSapiPage([]));

  const page = parseBinanceSapiPage({
    code: "000000",
    success: true,
    data: [
      // válido con note
      { transactionId: "a", transactionTime: 1, amount: "10.00371", currency: "USDT", note: "ABCDE" },
      // válido sin note / note vacía / note con espacios
      { transactionId: "b", transactionTime: 1, amount: "10.00001", currency: "USDT", note: "" },
      { transactionId: "c", transactionTime: 1, amount: "10.00002", currency: "USDT", note: "   " },
      { transactionId: "d", transactionTime: 1, amount: "10.00003", currency: "USDT", note: "  ZZZZZ " },
      // transactionTime como string numérico
      { transactionId: "e", transactionTime: "1699999000000", amount: "10.00004", currency: "USDT" },
      // inválidos: se descartan y cuentan
      { transactionTime: 1, amount: "1", currency: "USDT" }, // sin id
      { transactionId: "f", amount: "1", currency: "USDT" }, // sin time
      { transactionId: "g", transactionTime: 1, amount: 1, currency: "USDT" }, // amount no string
      { transactionId: "h", transactionTime: 1, amount: "1e2", currency: "USDT" }, // amount inválido
      { transactionId: "i", transactionTime: 1, amount: "1", currency: "usdt" }, // currency inválida
      { transactionId: "j", transactionTime: 1, amount: "1", currency: "USDT", note: 123 }, // note no string
      { transactionId: "k", transactionTime: 1, amount: "1", currency: "USDT", note: "x".repeat(513) },
      null,
      "texto",
    ],
  });
  assert.equal(page.rawCount, 14);
  assert.equal(page.invalidCount, 9);
  assert.equal(page.transactions.length, 5);
  assert.deepEqual(page.transactions.map((t) => [t.transactionId, t.note]), [
    ["a", "ABCDE"],
    ["b", null],
    ["c", null],
    ["d", "ZZZZZ"],
    ["e", null],
  ]);
  assert.equal(page.transactions[4]!.transactionTime, 1_699_999_000_000);
});

test("parseBinanceSapiTransaction: amount con signo y decimales máximos", () => {
  const ok = parseBinanceSapiTransaction({
    transactionId: 42,
    transactionTime: 1,
    amount: "-10.00000000",
    currency: "USDT",
  });
  assert.equal(ok?.transactionId, "42");
  assert.equal(ok?.amount, "-10.00000000");
  assert.equal(ok?.note, null);
  assert.equal(ok?.orderId, null);
  // 9 decimales → fuera de dominio
  assert.equal(
    parseBinanceSapiTransaction({
      transactionId: "1",
      transactionTime: 1,
      amount: "1.000000001",
      currency: "USDT",
    }),
    null,
  );
});

test("parseBinanceSapiTransaction: valida y normaliza todos los campos", () => {
  assert.deepEqual(
    parseBinanceSapiTransaction({
      transactionId: "  id  ",
      transactionTime: "123",
      amount: " 10.00371 ",
      currency: " USDT ",
      note: " ABCDE ",
      orderId: " 42 ",
      orderType: " C2C ",
    }),
    {
      transactionId: "id",
      transactionTime: 123,
      amount: "10.00371",
      currency: "USDT",
      note: "ABCDE",
      orderId: "42",
      orderType: "C2C",
    },
  );
  assert.equal(
    parseBinanceSapiTransaction({
      transactionId: 0,
      transactionTime: "9007199254740991",
      amount: "1",
      currency: "USD",
      note: "x".repeat(512),
      orderId: 0,
    })?.transactionId,
    "0",
  );
  assert.equal(
    parseBinanceSapiTransaction({
      transactionId: "a".repeat(128),
      transactionTime: 1,
      amount: "1".repeat(32),
      currency: "USDT",
      orderType: "a".repeat(80),
    })?.orderType,
    "a".repeat(64),
  );

  for (const raw of [null, undefined, "x", 42, [], true]) {
    assert.equal(parseBinanceSapiTransaction(raw), null);
  }
  const valid = {
    transactionId: "id",
    transactionTime: 1,
    amount: "10.00",
    currency: "USDT",
  };
  for (const transactionId of [
    "",
    "   ",
    "a".repeat(129),
    -1,
    1.5,
    9007199254740992,
    null,
    undefined,
    true,
    {},
  ]) {
    assert.equal(
      parseBinanceSapiTransaction({ ...valid, transactionId }),
      null,
      `id ${String(transactionId)}`,
    );
  }
  for (const transactionTime of [
    0,
    -1,
    1.5,
    9007199254740992,
    Number.NaN,
    "0",
    "abc",
    "1.5",
    "1".repeat(17),
    "9007199254740992",
    "",
    null,
    undefined,
  ]) {
    assert.equal(
      parseBinanceSapiTransaction({ ...valid, transactionTime }),
      null,
      `time ${String(transactionTime)}`,
    );
  }
  for (const amount of [
    "",
    " ",
    "1e2",
    "+1",
    ".5",
    "1.",
    "1.2.3",
    "1,2",
    "1.000000001",
    "1".repeat(33),
    1,
    null,
    undefined,
  ]) {
    assert.equal(
      parseBinanceSapiTransaction({ ...valid, amount }),
      null,
      `amount ${String(amount)}`,
    );
  }
  for (const currency of [
    "",
    "U",
    "USDTX1234567890",
    "usdt",
    "US DT",
    "U$",
    1,
    null,
    undefined,
  ]) {
    assert.equal(
      parseBinanceSapiTransaction({ ...valid, currency }),
      null,
      `currency ${String(currency)}`,
    );
  }
  for (const note of [123, {}, [], true, "x".repeat(513)]) {
    assert.equal(
      parseBinanceSapiTransaction({ ...valid, note }),
      null,
      `note ${String(note)}`,
    );
  }
  for (const note of [undefined, null, "", "   "]) {
    assert.equal(
      parseBinanceSapiTransaction({ ...valid, note })?.note,
      null,
      `note blanca ${String(note)}`,
    );
  }
  for (const orderId of [-1, 1.5, {}, "x".repeat(129), "", "   "]) {
    assert.equal(
      parseBinanceSapiTransaction({ ...valid, orderId })?.orderId,
      null,
      `orderId ${String(orderId)}`,
    );
  }
  for (const orderType of [123, null, undefined, "", "   "]) {
    assert.equal(
      parseBinanceSapiTransaction({ ...valid, orderType })?.orderType,
      null,
      `orderType ${String(orderType)}`,
    );
  }
});

test("parseBinanceSapiPage: payload inválido y códigos de error", () => {
  for (const payload of [null, undefined, "x", 42, true, []]) {
    assert.throws(
      () => parseBinanceSapiPage(payload),
      (err: unknown) =>
        err instanceof BinanceSapiError && err.kind === "invalid_response",
      `payload ${String(payload)}`,
    );
  }
  for (const code of [123, "", "abc", "weird", "123456789"]) {
    assert.throws(
      () => parseBinanceSapiPage({ code, data: [] }),
      (err: unknown) =>
        err instanceof BinanceSapiError &&
        err.kind === "api" &&
        err.apiCode === null,
      `code ${String(code)}`,
    );
  }
  assert.equal(
    parseBinanceSapiPage({ code: "000000", data: [] }).invalidCount,
    0,
  );
});

test("cliente: defaults globales, bordes de rango/limit y clock inválido", async () => {
  const originalFetch = globalThis.fetch;
  const before = Date.now();
  let captured: URL | null = null;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    captured = new URL(String(input));
    return jsonResponse({ code: "000000", data: [] });
  }) as typeof fetch;
  try {
    const defaultClient = createBinanceSapiClient(CONFIG);
    const range = { startTime: 1_699_900_000_000, endTime: 1_700_000_000_000 };
    await defaultClient.getPayTransactions(range);
    const timestamp = Number(captured!.searchParams.get("timestamp"));
    assert.ok(timestamp >= before - 1_000 && timestamp <= Date.now() + 1_000);
  } finally {
    globalThis.fetch = originalFetch;
  }

  const urls: URL[] = [];
  const client = createBinanceSapiClient(CONFIG, {
    clock: { now: () => new Date(1_700_000_000_000) },
    fetchImpl: async (input) => {
      urls.push(new URL(String(input)));
      return jsonResponse({ code: "000000", data: [] });
    },
  });
  const base = { startTime: 1_699_900_000_000, endTime: 1_700_000_000_000 };
  await client.getPayTransactions({ ...base, limit: 1 });
  assert.equal(urls[0]!.searchParams.get("limit"), "1");
  await client.getPayTransactions({ startTime: 1_000, endTime: 1_000 });
  await client.getPayTransactions({
    startTime: 1_000,
    endTime: 1_000 + 90 * 24 * 60 * 60 * 1000,
  });

  for (const bad of [
    { ...base, limit: 0 },
    { ...base, limit: 101 },
    { ...base, limit: 1.5 },
    { ...base, startTime: 0 },
    { ...base, endTime: 0 },
    { ...base, startTime: 1.5 },
    { ...base, endTime: Number.NaN },
  ]) {
    await assert.rejects(
      () => client.getPayTransactions(bad),
      /invalid Binance SAPI query parameters/,
    );
  }
  await assert.rejects(
    () =>
      client.getPayTransactions({
        startTime: base.endTime,
        endTime: base.startTime,
      }),
    /invalid Binance SAPI time range/,
  );
  await assert.rejects(
    () =>
      client.getPayTransactions({
        startTime: 1_000,
        endTime: 1_000 + 90 * 24 * 60 * 60 * 1000 + 1,
      }),
    /exceeds 90 days/,
  );
  for (const time of [0, -5, Number.NaN]) {
    const badClock = createBinanceSapiClient(CONFIG, {
      clock: { now: () => new Date(time) },
      fetchImpl: async () => jsonResponse({ code: "000000", data: [] }),
    });
    await assert.rejects(
      () => badClock.getPayTransactions(base),
      /invalid clock/,
    );
  }
});

test("cliente: Retry-After ausente/inválido/cero y con espacios", async () => {
  const clock = { now: () => new Date(1_700_000_000_000) };
  const range = { startTime: 1_699_900_000_000, endTime: 1_700_000_000_000 };
  const invalidRetryAfterCases: Array<Record<string, string>> = [
    {},
    { "retry-after": "0" },
    { "retry-after": "abc" },
    { "retry-after": "-1" },
    { "retry-after": "1.5" },
    { "retry-after": "" },
  ];
  for (const headers of invalidRetryAfterCases) {
    const client = createBinanceSapiClient(CONFIG, {
      clock,
      fetchImpl: async () =>
        new Response("{}", { status: 429, headers }),
    });
    await assert.rejects(
      () => client.getPayTransactions(range),
      (err: unknown) =>
        err instanceof BinanceSapiError &&
        err.kind === "http" &&
        err.status === 429 &&
        err.retryAfterSeconds === null,
    );
  }
  const spaced = createBinanceSapiClient(CONFIG, {
    clock,
    fetchImpl: async () =>
      ({
        ok: false,
        status: 429,
        headers: { get: () => " 7 " },
      }) as unknown as Response,
  });
  await assert.rejects(
    () => spaced.getPayTransactions(range),
    (err: unknown) =>
      err instanceof BinanceSapiError && err.retryAfterSeconds === 7,
  );
});
