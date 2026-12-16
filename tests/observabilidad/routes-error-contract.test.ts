/**
 * AC-OBS-07/09/11/13 — contrato de error de Route Handlers: ningún `throw error`
 * escapa, el error inesperado devuelve 500 opaco `problem+json` con el mismo
 * `correlationId` en body/header/log JSON de una línea, y los errores de negocio
 * conservan su code/status. Se ejercitan handlers reales sin red ni BD.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import {
  CORRELATION_HEADER,
  requestIdsFromRequest,
} from "../../src/lib/errors/correlation.ts";
import { INTERNAL_ERROR, VALIDATION_FAILED } from "../../src/lib/errors/codes.ts";
import { BusinessError } from "../../src/lib/errors/problem.ts";
import {
  requestProblemResponse,
  toProblemResponseForRequest,
  withRequestCorrelation,
} from "../../src/lib/errors/route-response.ts";
import { ProblemDetailsSchema } from "../../src/lib/errors/shapes.ts";
import { GET as getOrderToken } from "../../src/app/api/orders/[token]/route.ts";
import { POST as postClaim } from "../../src/app/api/orders/[token]/claim/route.ts";
import { POST as postLink } from "../../src/app/api/orders/[token]/link/route.ts";
import { POST as postPayment } from "../../src/app/api/orders/[token]/payment/route.ts";
import { GET as getRepurchase } from "../../src/app/api/orders/[token]/repurchase/route.ts";
import { POST as postOrder } from "../../src/app/api/orders/route.ts";
import { POST as postQuote } from "../../src/app/api/orders/quote/route.ts";
import { POST as postRecover } from "../../src/app/api/orders/recover/route.ts";
import { GET as getConversations } from "../../src/app/api/chat/conversations/route.ts";
import { POST as postConversations } from "../../src/app/api/chat/conversations/route.ts";
import { POST as postClose } from "../../src/app/api/chat/conversations/[id]/close/route.ts";
import { POST as postRefund } from "../../src/app/api/chat/conversations/[id]/refund-requests/route.ts";
import { POST as postDelivery } from "../../src/app/api/account/deliveries/[orderItemId]/content/route.ts";
import { POST as postResetRequest } from "../../src/app/api/auth/password-reset/request/route.ts";
import { POST as postConfirmEmail } from "../../src/app/api/account/email-verification/confirm/route.ts";

const UUID_V4_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const CORRELATION_ID = "abcdef01-2345-4789-abcd-ef0123456789";
const DSN_PASSWORD = "route-dsn-pass-sentinel";
const DSN_ERROR = `fallo interno postgres://user:${DSN_PASSWORD}@db.internal:5432/playnex`;
const BOOM = new Error(DSN_ERROR);
const PII_EMAIL = "pii-route@example.test";
const BODY_SENTINEL = "body-sentinel-no-log";
const COOKIE_SENTINEL = "cookie-sentinel-no-log";
const AUTH_SENTINEL = "Bearer auth-sentinel-no-log";

async function capture<T>(
  fn: () => Promise<T> | T,
): Promise<{ result: T; lines: string[] }> {
  const lines: string[] = [];
  const originalError = console.error;
  const originalWarn = console.warn;
  const originalLog = console.log;
  const record = (...args: unknown[]) => {
    lines.push(args.map((arg) => String(arg)).join(" "));
  };
  console.error = record;
  console.warn = record;
  console.log = record;
  try {
    return { result: await fn(), lines };
  } finally {
    console.error = originalError;
    console.warn = originalWarn;
    console.log = originalLog;
  }
}

function requestWithHeaders(
  url: string,
  init: RequestInit,
  opts: {
    correlationId?: string;
    throwOn?: string;
    extraHeaders?: Record<string, string>;
  } = {},
): Request {
  const base = new Headers(init.headers);
  if (opts.correlationId) base.set(CORRELATION_HEADER, opts.correlationId);
  base.set("cookie", `sid=${COOKIE_SENTINEL}`);
  base.set("authorization", AUTH_SENTINEL);
  base.set("x-api-key", BODY_SENTINEL);
  base.set("x-secret-key", BODY_SENTINEL);
  for (const [key, value] of Object.entries(opts.extraHeaders ?? {})) {
    base.set(key, value);
  }
  const request = new Request(url, { ...init, headers: base });
  if (opts.throwOn) {
    const throwOn = opts.throwOn;
    Object.defineProperty(request, "headers", {
      value: {
        get(name: string): string | null {
          if (name.toLowerCase() === throwOn) throw BOOM;
          return base.get(name);
        },
      },
    });
  }
  return request;
}

async function expectedInternalProblem(
  response: Response,
  lines: string[],
  input: {
    correlationId: string;
    route: string;
    method: string;
    event: string;
    errorPattern?: RegExp;
  },
): Promise<void> {
  assert.equal(response.status, 500);
  assert.equal(response.headers.get("Content-Type"), "application/problem+json");
  assert.equal(response.headers.get(CORRELATION_HEADER), input.correlationId);
  assert.match(response.headers.get("x-request-id") ?? "", UUID_V4_RE);
  const body = ProblemDetailsSchema.parse(await response.json());
  assert.equal(body.status, 500);
  assert.equal(body.code, INTERNAL_ERROR);
  assert.equal(body.correlationId, input.correlationId);
  assert.equal(body.instance, input.route);
  for (const leaked of ["postgres", DSN_PASSWORD, "fallo interno", "stack"]) {
    assert.equal(body.detail.includes(leaked), false, leaked);
  }

  assert.equal(lines.length, 1, "una sola línea de log por error inesperado");
  const raw = lines[0]!;
  for (const secret of [DSN_PASSWORD, PII_EMAIL, BODY_SENTINEL, COOKIE_SENTINEL, AUTH_SENTINEL]) {
    assert.equal(raw.includes(secret), false, secret);
  }
  const line = JSON.parse(raw) as Record<string, unknown>;
  assert.deepEqual(Object.keys(line).sort(), [
    "correlationId",
    "error",
    "event",
    "level",
    "method",
    "requestId",
    "route",
    "status",
    "ts",
  ]);
  assert.equal(line.level, "error");
  assert.equal(line.event, input.event);
  assert.equal(line.correlationId, input.correlationId);
  assert.match(String(line.requestId), UUID_V4_RE);
  assert.equal(line.route, input.route);
  assert.equal(line.method, input.method);
  assert.equal(line.status, 500);
  assert.match(
    String(line.error),
    input.errorPattern ?? /postgres:\/\/\*\*\*@db\.internal/,
  );
  for (const value of Object.values(line)) {
    assert.notEqual(typeof value, "object");
  }
}

test("AC-OBS-11: requestProblemResponse conserva error de negocio y sanea inesperado", async () => {
  const request = new Request("http://localhost/api/example", {
    method: "POST",
    headers: { [CORRELATION_HEADER]: CORRELATION_ID },
  });

  const business = requestProblemResponse({
    error: new BusinessError(VALIDATION_FAILED, "Dato inválido", undefined, {
      field: ["invalid"],
    }),
    request,
    instance: "/api/example",
    event: "example.failed",
    headers: { "cache-control": "no-store" },
  });
  assert.equal(business.status, 422);
  assert.equal(business.headers.get("cache-control"), "no-store");
  assert.equal(business.headers.get(CORRELATION_HEADER), CORRELATION_ID);
  const businessBody = ProblemDetailsSchema.parse(await business.json());
  assert.equal(businessBody.code, VALIDATION_FAILED);
  assert.equal(businessBody.correlationId, CORRELATION_ID);
  assert.deepEqual(businessBody.errors, [
    { field: "field", code: "invalid" },
  ]);

  const lines = await capture(async () => {
    const unexpected = toProblemResponseForRequest({
      error: new Error(DSN_ERROR),
      request,
      instance: "/api/example",
      event: "example.failed",
    });
    return unexpected;
  });
  await expectedInternalProblem(lines.result, lines.lines, {
    correlationId: CORRELATION_ID,
    route: "/api/example",
    method: "POST",
    event: "example.failed",
  });
});

test("AC-OBS-13: withRequestCorrelation preserva body/status/headers y cubre redirect", async () => {
  const request = new Request("http://localhost/api/ok", {
    headers: { [CORRELATION_HEADER]: CORRELATION_ID },
  });
  const success = withRequestCorrelation(
    Response.json(
      { data: { ok: true } },
      { status: 201, headers: { "cache-control": "no-store" } },
    ),
    request,
  );
  assert.equal(success.status, 201);
  assert.equal(success.headers.get("cache-control"), "no-store");
  assert.equal(success.headers.get(CORRELATION_HEADER), CORRELATION_ID);
  assert.deepEqual(await success.json(), { data: { ok: true } });

  const anonymous = withRequestCorrelation(
    Response.json({ data: null }),
    new Request("http://localhost/api/ok"),
  );
  assert.match(anonymous.headers.get(CORRELATION_HEADER) ?? "", UUID_V4_RE);
  assert.equal(anonymous.status, 200);

  const redirect = withRequestCorrelation(
    Response.redirect("https://shop.example/cuenta", 303),
    request,
  );
  assert.equal(redirect.status, 303);
  assert.equal(redirect.headers.get("location"), "https://shop.example/cuenta");
  assert.equal(redirect.headers.get(CORRELATION_HEADER), CORRELATION_ID);

  const direct = requestIdsFromRequest(request);
  assert.equal(direct.correlationId, CORRELATION_ID);
});

test("AC-OBS-11/07: orders — ningún throw escapa en create/quote/recover", async () => {
  const cases = [
    {
      name: "create",
      call: (request: Request) =>
        postOrder(request),
      init: {
        method: "POST",
        headers: { "content-type": "application/json", "idempotency-key": "idem-key-123" },
        body: JSON.stringify({
          lines: [{ variantId: randomUUID(), quantity: 1 }],
          currency: "BOB",
          methodCode: "qr_bob",
          guestEmail: PII_EMAIL,
          captchaToken: BODY_SENTINEL,
        }),
      },
      route: "/api/orders",
      event: "orders.create.failed",
    },
    {
      name: "quote",
      call: (request: Request) => postQuote(request),
      init: {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          lines: [{ variantId: randomUUID(), quantity: 1 }],
          currency: "BOB",
          note: BODY_SENTINEL,
        }),
      },
      route: "/api/orders/quote",
      event: "orders.quote.failed",
    },
    {
      name: "recover",
      call: (request: Request) => postRecover(request),
      init: {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: PII_EMAIL, captchaToken: BODY_SENTINEL }),
      },
      route: "/api/orders/recover",
      event: "orders.recover.failed",
    },
  ] as const;

  for (const scenario of cases) {
    const request = requestWithHeaders(
      `http://localhost${scenario.route}`,
      scenario.init,
      { correlationId: CORRELATION_ID, throwOn: "x-forwarded-for" },
    );
    const { result: response, lines } = await capture(() => scenario.call(request));
    await expectedInternalProblem(response, lines, {
      correlationId: CORRELATION_ID,
      route: scenario.route,
      method: "POST",
      event: scenario.event,
    });
  }
});

test("AC-OBS-11/07: orders/[token] — params rechazados → 500 problem+json y log único", async () => {
  const scenarios = [
    {
      call: () =>
        getOrderToken(
          requestWithHeaders(`http://localhost/api/orders/tok`, { method: "GET" }, { correlationId: CORRELATION_ID }),
          { params: Promise.reject(BOOM) },
        ),
      route: "/api/orders/[token]",
      method: "GET",
      event: "orders.read.failed",
    },
    {
      call: () =>
        postClaim(
          requestWithHeaders(
            `http://localhost/api/orders/tok/claim`,
            { method: "POST", body: "{}" },
            { correlationId: CORRELATION_ID },
          ),
          { params: Promise.reject(BOOM) },
        ),
      route: "/api/orders/[token]/claim",
      method: "POST",
      event: "orders.claim.failed",
    },
    {
      call: () =>
        postLink(
          requestWithHeaders(
            `http://localhost/api/orders/tok/link`,
            { method: "POST" },
            { correlationId: CORRELATION_ID },
          ),
          { params: Promise.reject(BOOM) },
        ),
      route: "/api/orders/[token]/link",
      method: "POST",
      event: "orders.link.failed",
    },
    {
      call: () =>
        postPayment(
          requestWithHeaders(
            `http://localhost/api/orders/tok/payment`,
            { method: "POST", body: JSON.stringify({ methodCode: "qr_bob" }) },
            { correlationId: CORRELATION_ID },
          ),
          { params: Promise.reject(BOOM) },
        ),
      route: "/api/orders/[token]/payment",
      method: "POST",
      event: "orders.payment.failed",
    },
    {
      call: () =>
        getRepurchase(
          requestWithHeaders(
            `http://localhost/api/orders/tok/repurchase`,
            { method: "GET" },
            { correlationId: CORRELATION_ID },
          ),
          { params: Promise.reject(BOOM) },
        ),
      route: "/api/orders/[token]/repurchase",
      method: "GET",
      event: "orders.repurchase.failed",
    },
  ] as const;

  for (const scenario of scenarios) {
    const { result: response, lines } = await capture(() => scenario.call());
    await expectedInternalProblem(response, lines, {
      correlationId: CORRELATION_ID,
      route: scenario.route,
      method: scenario.method,
      event: scenario.event,
    });
  }
});

test("AC-OBS-11/07: chat — conversations/close/refund sin throw y con log JSON", async () => {
  const conversationRequest = requestWithHeaders(
    "http://localhost/api/chat/conversations",
    { method: "GET" },
    { correlationId: CORRELATION_ID },
  );
  const conversation = await capture(() => getConversations(conversationRequest));
  await expectedInternalProblem(conversation.result, conversation.lines, {
    correlationId: CORRELATION_ID,
    route: "/api/chat/conversations",
    method: "GET",
    event: "chat.conversations.failed",
    errorPattern: /next\/headers stub/,
  });

  const close = await capture(() =>
    postClose(
      requestWithHeaders(
        "http://localhost/api/chat/conversations/id/close",
        { method: "POST" },
        { correlationId: CORRELATION_ID },
      ),
      { params: Promise.reject(BOOM) },
    ),
  );
  await expectedInternalProblem(close.result, close.lines, {
    correlationId: CORRELATION_ID,
    route: "/api/chat/conversations/[id]/close",
    method: "POST",
    event: "chat.close.failed",
  });

  const refund = await capture(() =>
    postRefund(
      requestWithHeaders(
        "http://localhost/api/chat/conversations/id/refund-requests",
        {
          method: "POST",
          body: JSON.stringify({
            orderItemId: randomUUID(),
            note: BODY_SENTINEL,
          }),
        },
        { correlationId: CORRELATION_ID },
      ),
      { params: Promise.reject(BOOM) },
    ),
  );
  await expectedInternalProblem(refund.result, refund.lines, {
    correlationId: CORRELATION_ID,
    route: "/api/chat/conversations/[id]/refund-requests",
    method: "POST",
    event: "chat.refund.failed",
  });
});

test("AC-OBS-11/07: account — deliveries/[orderItemId]/content responde problem+json", async () => {
  const { result: response, lines } = await capture(() =>
    postDelivery(
      requestWithHeaders(
        "http://localhost/api/account/deliveries/item/content",
        { method: "POST" },
        { correlationId: CORRELATION_ID },
      ),
      { params: Promise.reject(BOOM) },
    ),
  );
  await expectedInternalProblem(response, lines, {
    correlationId: CORRELATION_ID,
    route: "/api/account/deliveries/[orderItemId]/content",
    method: "POST",
    event: "account.delivery_content.failed",
  });
});

test("AC-OBS-11: errores de negocio conservan code/status y no ensucian logs", async () => {
  const scenarios = [
    {
      call: () =>
        postOrder(
          requestWithHeaders(
            "http://localhost/api/orders",
            { method: "POST", body: "{not-json" },
            { correlationId: CORRELATION_ID },
          ),
        ),
      expectedStatus: 422,
      expectedCode: VALIDATION_FAILED,
      expectedHeader: "no-store",
    },
    {
      call: () =>
        postConversations(
          requestWithHeaders(
            "http://localhost/api/chat/conversations",
            { method: "POST", body: "{not-json" },
            { correlationId: CORRELATION_ID },
          ),
        ),
      expectedStatus: 422,
      expectedCode: VALIDATION_FAILED,
      expectedHeader: "no-store",
    },
    {
      call: () =>
        postResetRequest(
          requestWithHeaders(
            "http://localhost/api/auth/password-reset/request",
            { method: "POST", body: "{not-json" },
            { correlationId: CORRELATION_ID },
          ),
        ),
      expectedStatus: 422,
      expectedCode: VALIDATION_FAILED,
      expectedHeader: null,
    },
    {
      call: () =>
        postConfirmEmail(
          requestWithHeaders(
            "http://localhost/api/account/email-verification/confirm",
            { method: "POST", body: "{not-json" },
            { correlationId: CORRELATION_ID },
          ),
        ),
      expectedStatus: 422,
      expectedCode: VALIDATION_FAILED,
      expectedHeader: null,
    },
  ] as const;

  for (const scenario of scenarios) {
    const { result: response, lines } = await capture(() => scenario.call());
    assert.equal(lines.length, 0, "un error de negocio no es error inesperado");
    assert.equal(response.status, scenario.expectedStatus);
    assert.equal(response.headers.get("Content-Type"), "application/problem+json");
    assert.equal(response.headers.get(CORRELATION_HEADER), CORRELATION_ID);
    assert.match(response.headers.get("x-request-id") ?? "", UUID_V4_RE);
    if (scenario.expectedHeader) {
      assert.equal(response.headers.get("cache-control"), scenario.expectedHeader);
    }
    const body = ProblemDetailsSchema.parse(await response.json());
    assert.equal(body.code, scenario.expectedCode);
    assert.equal(body.correlationId, CORRELATION_ID);
  }
});
