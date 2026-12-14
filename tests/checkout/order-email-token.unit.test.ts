/**
 * Unit (sin PG) — token de correo del invitado y resolución por token.
 *
 * Red de Stryker para `order-access.ts`: fija el TTL, el hash-only, la
 * validación de `purpose`/vigencia/revocación por SQL, la comparación
 * timing-safe, el fallback del token de correo y el 404 uniforme. Usa un
 * Queryable falso para que los mutantes se maten sin `playnex_test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Queryable } from "../../src/features/product-detail/lib/price-fx.ts";
import {
  assertAccessTokenMatchesHash,
  EMAIL_DELIVERY_TOKEN_TTL_DAYS,
  getOrderByAccessToken,
  issueEmailDeliveryToken,
  pollOrderByAccessToken,
  purgeExpiredOrderAccessTokens,
  recoverOrdersByGuestEmail,
  resolveEmailDeliveryToken,
  claimOrderIssue,
  linkGuestOrderToUser,
} from "../../src/features/checkout/lib/order-access.ts";
import {
  EMAIL_NOT_VERIFIED,
  ORDER_NOT_FOUND,
  VALIDATION_FAILED,
} from "../../src/lib/errors/codes.ts";
import { BusinessError } from "../../src/lib/errors/problem.ts";
import {
  generateOpaqueToken,
  hashOpaqueToken,
} from "../../src/lib/tokens/opaque-token.ts";

const DAY_MS = 24 * 60 * 60 * 1_000;
const TTL_MS = EMAIL_DELIVERY_TOKEN_TTL_DAYS * DAY_MS;

type FakeResult = { rows: unknown[]; rowCount?: number | null };
type Handler = (text: string, params: readonly unknown[]) => FakeResult;
type Call = { text: string; params: readonly unknown[] };

function fakeDb(handler: Handler): { db: Queryable; calls: Call[] } {
  const calls: Call[] = [];
  const query = async (text: string, params?: unknown[]) => {
    const bound = params ?? [];
    calls.push({ text, params: bound });
    const result = handler(text, bound);
    return {
      rows: result.rows,
      rowCount: result.rowCount === undefined ? result.rows.length : result.rowCount,
    };
  };
  return { db: { query } as unknown as Queryable, calls };
}

function orderRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    public_code: "PX-000123",
    status: "paid",
    currency: "BOB",
    total: "250.00",
    price_audience: "client",
    fx_rate_to_bob: "6.960000",
    expires_at: null,
    guest_email: "guest@test.local",
    user_id: null,
    updated_at: new Date("2026-12-01T10:00:00.000Z"),
    access_token_hash: null,
    ...overrides,
  };
}

function isBusinessError(code: string) {
  return (error: unknown): boolean =>
    error instanceof BusinessError && error.code === code;
}

test("EMAIL_DELIVERY_TOKEN_TTL_DAYS es 30 días", () => {
  assert.equal(EMAIL_DELIVERY_TOKEN_TTL_DAYS, 30);
  assert.equal(TTL_MS, 2_592_000_000);
});

test("issue: persiste solo el sha256, purpose email_delivery y expires_at = now + TTL", async () => {
  const now = new Date("2026-12-01T12:00:00.000Z");
  const { db, calls } = fakeDb(() => ({ rows: [], rowCount: 0 }));

  const issued = await issueEmailDeliveryToken(db, { orderId: "order-1", now });

  assert.equal(calls.length, 1);
  assert.match(calls[0].text, /INSERT INTO order_access_tokens/);
  const [orderId, hash, purpose, expiresAt, createdAt] = calls[0].params;
  assert.equal(orderId, "order-1");
  assert.equal(purpose, "email_delivery");
  assert.ok(Buffer.isBuffer(hash));
  assert.deepEqual(hash, hashOpaqueToken(issued.plaintext));
  assert.equal((hash as Buffer).length, 32);
  assert.equal(expiresAt, new Date(now.getTime() + TTL_MS).toISOString());
  assert.equal(createdAt, now.toISOString());
  assert.equal(issued.expiresAt.getTime(), now.getTime() + TTL_MS);
  assert.ok(issued.plaintext.length > 0);
  // El plaintext nunca viaja como parámetro del INSERT.
  assert.ok(!calls[0].params.includes(issued.plaintext));
});

test("issue: sin `now` usa el reloj actual (fallback documentado)", async () => {
  const before = Date.now();
  const { db } = fakeDb(() => ({ rows: [], rowCount: 0 }));
  const issued = await issueEmailDeliveryToken(db, { orderId: "order-1" });
  const after = Date.now();

  assert.ok(issued.expiresAt.getTime() >= before + TTL_MS);
  assert.ok(issued.expiresAt.getTime() <= after + TTL_MS);
});

test("resolve: rechaza vacío y > 256 sin tocar la base", async () => {
  const { db, calls } = fakeDb(() => ({ rows: [] }));

  assert.equal(await resolveEmailDeliveryToken(db, ""), null);
  assert.equal(await resolveEmailDeliveryToken(db, "x".repeat(257)), null);
  assert.equal(calls.length, 0);

  // 256 es el borde: todavía consulta.
  assert.equal(await resolveEmailDeliveryToken(db, "x".repeat(256)), null);
  assert.equal(calls.length, 1);
});

test("resolve: fila vigente y hash correcto → orderId; consulta purpose/vigencia", async () => {
  const now = new Date("2026-12-01T12:00:00.000Z");
  const token = generateOpaqueToken();
  const { db, calls } = fakeDb(() => ({
    rows: [{ order_id: "order-9", token_hash: token.hash }],
  }));

  const resolved = await resolveEmailDeliveryToken(db, token.plaintext, now);

  assert.deepEqual(resolved, { orderId: "order-9" });
  assert.equal(calls[0].params[0] instanceof Buffer, true);
  assert.deepEqual(calls[0].params[0], hashOpaqueToken(token.plaintext));
  assert.equal(calls[0].params[1], "email_delivery");
  assert.equal(calls[0].params[2], now.toISOString());
  assert.match(calls[0].text, /purpose = \$2/);
  assert.match(calls[0].text, /revoked_at IS NULL/);
  assert.match(calls[0].text, /expires_at > \$3/);
});

test("resolve: hash como Uint8Array también verifica (sin Buffer)", async () => {
  const token = generateOpaqueToken();
  const { db } = fakeDb(() => ({
    rows: [{ order_id: "order-9", token_hash: new Uint8Array(token.hash) }],
  }));

  assert.deepEqual(await resolveEmailDeliveryToken(db, token.plaintext), {
    orderId: "order-9",
  });
});

test("resolve: sin fila, hash nulo, tipo inválido o hash distinto → null", async () => {
  const token = generateOpaqueToken();
  const other = generateOpaqueToken();

  const cases: Array<unknown> = [
    null,
    "no-es-un-hash",
    other.hash,
  ];
  for (const stored of cases) {
    const { db } = fakeDb(() => ({
      rows: stored === null ? [] : [{ order_id: "order-9", token_hash: stored }],
    }));
    assert.equal(
      await resolveEmailDeliveryToken(db, token.plaintext),
      null,
      String(stored),
    );
  }
});

test("purge: cutoff = now - TTL, limit por defecto 200 y devuelve rowCount", async () => {
  const now = new Date("2026-12-20T00:00:00.000Z");
  const { db, calls } = fakeDb(() => ({ rows: [], rowCount: 3 }));

  assert.equal(await purgeExpiredOrderAccessTokens(db, { now }), 3);
  assert.equal(calls[0].params[0], new Date(now.getTime() - TTL_MS).toISOString());
  assert.equal(calls[0].params[1], 200);
  assert.match(calls[0].text, /DELETE FROM order_access_tokens/);
  assert.match(calls[0].text, /ORDER BY expires_at ASC/);
  assert.match(calls[0].text, /LIMIT \$2/);
});

test("purge: acota el limit a [1, 1000]", async () => {
  const now = new Date("2026-12-20T00:00:00.000Z");
  const cases: Array<[number, number]> = [
    [0, 1],
    [-10, 1],
    [1, 1],
    [350, 350],
    [1_000, 1_000],
    [1_001, 1_000],
    [5_000, 1_000],
  ];
  for (const [requested, expected] of cases) {
    const { db, calls } = fakeDb(() => ({ rows: [], rowCount: 0 }));
    await purgeExpiredOrderAccessTokens(db, { now, limit: requested });
    assert.equal(calls[0].params[1], expected, `limit ${requested}`);
  }
});

test("purge: rowCount nulo o ausente → 0 borrados", async () => {
  const now = new Date("2026-12-20T00:00:00.000Z");
  const { db: nullCount } = fakeDb(() => ({ rows: [], rowCount: null }));
  assert.equal(await purgeExpiredOrderAccessTokens(nullCount, { now }), 0);

  const { db: undefinedCount } = fakeDb(() => ({ rows: [], rowCount: undefined }));
  assert.equal(await purgeExpiredOrderAccessTokens(undefinedCount, { now }), 0);
});

test("assertAccessTokenMatchesHash: hash distinto o de longitud inválida → ORDER_NOT_FOUND", () => {
  const a = generateOpaqueToken();
  const b = generateOpaqueToken();

  assert.doesNotThrow(() => assertAccessTokenMatchesHash(a.plaintext, a.hash));
  assert.throws(
    () => assertAccessTokenMatchesHash(a.plaintext, b.hash),
    isBusinessError(ORDER_NOT_FOUND),
  );
  assert.throws(
    () => assertAccessTokenMatchesHash(a.plaintext, Buffer.from([1, 2, 3])),
    isBusinessError(ORDER_NOT_FOUND),
  );
});

test("getOrderByAccessToken: token vacío o > 256 → 404 sin consultar", async () => {
  const { db, calls } = fakeDb(() => ({ rows: [] }));

  await assert.rejects(
    () => getOrderByAccessToken(db, ""),
    isBusinessError(ORDER_NOT_FOUND),
  );
  await assert.rejects(
    () => getOrderByAccessToken(db, "x".repeat(257)),
    isBusinessError(ORDER_NOT_FOUND),
  );
  assert.equal(calls.length, 0);
});

test("getOrderByAccessToken: 256 caracteres todavía consulta (borde del límite)", async () => {
  const { db, calls } = fakeDb(() => ({ rows: [] }));

  await assert.rejects(
    () => getOrderByAccessToken(db, "x".repeat(256)),
    isBusinessError(ORDER_NOT_FOUND),
  );
  assert.ok(calls.length > 0, "el borde 256 no se rechaza antes de consultar");
});

test("pollOrderByAccessToken delega en getOrderByAccessToken", async () => {
  const token = generateOpaqueToken();
  const row = orderRow({ access_token_hash: token.hash });
  const { db } = fakeDb(() => ({ rows: [row] }));

  const view = await pollOrderByAccessToken(db, token.plaintext);
  assert.equal(view.orderId, row.id);
});

test("getOrderByAccessToken: token del checkout resuelve la vista completa", async () => {
  const token = generateOpaqueToken();
  const row = orderRow({
    access_token_hash: token.hash,
    expires_at: new Date("2026-12-31T00:00:00.000Z"),
  });
  const { db } = fakeDb(() => ({ rows: [row] }));

  const view = await getOrderByAccessToken(db, token.plaintext);

  assert.deepEqual(view, {
    orderId: row.id,
    publicCode: "PX-000123",
    status: "paid",
    currency: "BOB",
    total: "250.00",
    priceAudience: "client",
    fxRateToBob: "6.960000",
    expiresAt: "2026-12-31T00:00:00.000Z",
    guestEmail: "guest@test.local",
    userId: null,
    updatedAt: "2026-12-01T10:00:00.000Z",
  });
});

test("getOrderByAccessToken: fila del checkout sin hash → 404; hash distinto → 404", async () => {
  const token = generateOpaqueToken();
  const other = generateOpaqueToken();

  for (const accessTokenHash of [null, other.hash]) {
    const { db } = fakeDb(() => ({
      rows: [orderRow({ access_token_hash: accessTokenHash })],
    }));
    await assert.rejects(
      () => getOrderByAccessToken(db, token.plaintext),
      isBusinessError(ORDER_NOT_FOUND),
    );
  }
});

test("getOrderByAccessToken: cae al token de correo y carga el pedido por id", async () => {
  const token = generateOpaqueToken();
  const row = orderRow({ access_token_hash: null });
  const { db, calls } = fakeDb((text) => {
    if (text.includes("FROM order_access_tokens")) {
      return { rows: [{ order_id: row.id, token_hash: token.hash }] };
    }
    if (text.includes("WHERE id = $1")) return { rows: [row] };
    return { rows: [] };
  });

  const view = await getOrderByAccessToken(db, token.plaintext);

  assert.equal(view.orderId, row.id);
  assert.equal(calls.length, 3);
  assert.match(calls[1].text, /FROM order_access_tokens/);
  assert.match(calls[2].text, /WHERE id = \$1/);
});

test("getOrderByAccessToken: token de correo válido pero pedido inexistente → 404", async () => {
  const token = generateOpaqueToken();
  const { db } = fakeDb((text) => {
    if (text.includes("FROM order_access_tokens")) {
      return { rows: [{ order_id: "order-borrado", token_hash: token.hash }] };
    }
    return { rows: [] };
  });

  await assert.rejects(
    () => getOrderByAccessToken(db, token.plaintext),
    isBusinessError(ORDER_NOT_FOUND),
  );
});

test("recover: normaliza el email y devuelve hasta las filas con fecha ISO", async () => {
  const { db, calls } = fakeDb(() => ({
    rows: [
      {
        public_code: "PX-1",
        status: "paid",
        total: "10.00",
        currency: "BOB",
        created_at: new Date("2026-12-01T00:00:00.000Z"),
      },
      {
        public_code: "PX-2",
        status: "delivered",
        total: "20.00",
        currency: "BOB",
        created_at: new Date("2026-11-30T00:00:00.000Z"),
      },
    ],
  }));

  const rows = await recoverOrdersByGuestEmail(db, "  Guest@Test.Local  ");

  assert.equal(calls[0].params[0], "guest@test.local");
  assert.match(calls[0].text, /WHERE guest_email = \$1/);
  assert.match(calls[0].text, /LIMIT 10/);
  assert.deepEqual(rows, [
    {
      publicCode: "PX-1",
      status: "paid",
      total: "10.00",
      currency: "BOB",
      createdAt: "2026-12-01T00:00:00.000Z",
    },
    {
      publicCode: "PX-2",
      status: "delivered",
      total: "20.00",
      currency: "BOB",
      createdAt: "2026-11-30T00:00:00.000Z",
    },
  ]);
});

test("recover: email vacío o sin @ → VALIDATION_FAILED sin consultar", async () => {
  const { db, calls } = fakeDb(() => ({ rows: [] }));

  await assert.rejects(
    () => recoverOrdersByGuestEmail(db, "   "),
    isBusinessError(VALIDATION_FAILED),
  );
  await assert.rejects(
    () => recoverOrdersByGuestEmail(db, "sin-arroba"),
    isBusinessError(VALIDATION_FAILED),
  );
  assert.equal(calls.length, 0);
});

test("claim: pedido inexistente → 404", async () => {
  const { db } = fakeDb(() => ({ rows: [] }));
  await assert.rejects(
    () => claimOrderIssue({ db, orderId: "nope", session: null, guestEmail: "a@b.c" }),
    isBusinessError(ORDER_NOT_FOUND),
  );
});

test("claim: sesión de otro usuario → 404; del dueño reusa la conversación abierta", async () => {
  const order = { id: "order-1", user_id: "user-1", guest_email: null };

  const mismatch = fakeDb((text) =>
    text.includes("FROM conversations")
      ? { rows: [] }
      : { rows: [order] },
  );
  await assert.rejects(
    () =>
      claimOrderIssue({
        db: mismatch.db,
        orderId: "order-1",
        session: { userId: "user-2", role: "customer" },
      }),
    isBusinessError(ORDER_NOT_FOUND),
  );

  const existing = fakeDb((text) =>
    text.includes("FROM conversations")
      ? { rows: [{ id: "conv-7" }] }
      : { rows: [order] },
  );
  const result = await claimOrderIssue({
    db: existing.db,
    orderId: "order-1",
    session: { userId: "user-1", role: "customer" },
  });
  assert.deepEqual(result, { conversationId: "conv-7" });
  assert.equal(
    existing.calls.filter((call) => call.text.includes("INSERT INTO conversations"))
      .length,
    0,
  );
});

test("claim: guest con email que matchea (trim + case) inserta y devuelve la conversación", async () => {
  const order = { id: "order-1", user_id: null, guest_email: "  Guest@Test.Local " };
  const { db, calls } = fakeDb((text) => {
    if (text.includes("FROM conversations")) return { rows: [] };
    if (text.includes("INSERT INTO conversations")) {
      return { rows: [{ id: "conv-new" }] };
    }
    return { rows: [order] };
  });

  const result = await claimOrderIssue({
    db,
    orderId: "order-1",
    session: null,
    guestEmail: "  GUEST@test.LOCAL  ",
  });
  assert.deepEqual(result, { conversationId: "conv-new" });
  const insert = calls.find((call) => call.text.includes("INSERT INTO conversations"));
  assert.ok(insert);
  assert.deepEqual(insert.params, [null, order.guest_email, "order-1"]);
});

test("claim: guest con email distinto o vacío → 404", async () => {
  const order = { id: "order-1", user_id: null, guest_email: "guest@test.local" };
  for (const guestEmail of ["otro@test.local", "", null, undefined]) {
    const { db } = fakeDb(() => ({ rows: [order] }));
    await assert.rejects(
      () => claimOrderIssue({ db, orderId: "order-1", session: null, guestEmail }),
      isBusinessError(ORDER_NOT_FOUND),
      String(guestEmail),
    );
  }
});

test("claim: carrera de insert (23505) reusa la conversación; si desapareció → 404", async () => {
  const order = { id: "order-1", user_id: null, guest_email: "guest@test.local" };
  let conversationSelects = 0;
  const { db } = fakeDb((text) => {
    if (text.includes("FROM conversations")) {
      conversationSelects += 1;
      return conversationSelects === 1
        ? { rows: [] }
        : { rows: [{ id: "conv-race" }] };
    }
    if (text.includes("INSERT INTO conversations")) {
      throw Object.assign(new Error("duplicate"), { code: "23505" });
    }
    return { rows: [order] };
  });

  const result = await claimOrderIssue({
    db,
    orderId: "order-1",
    session: null,
    guestEmail: "guest@test.local",
  });
  assert.deepEqual(result, { conversationId: "conv-race" });

  const gone = fakeDb((text) => {
    if (text.includes("FROM conversations")) return { rows: [] };
    if (text.includes("INSERT INTO conversations")) {
      throw Object.assign(new Error("duplicate"), { code: "23505" });
    }
    return { rows: [order] };
  });
  await assert.rejects(
    () =>
      claimOrderIssue({
        db: gone.db,
        orderId: "order-1",
        session: null,
        guestEmail: "guest@test.local",
      }),
    isBusinessError(ORDER_NOT_FOUND),
  );
});

test("claim: un error distinto de 23505 se propaga sin enmascarar", async () => {
  const order = { id: "order-1", user_id: null, guest_email: "guest@test.local" };
  const thrownErrors: unknown[] = [
    Object.assign(new Error("boom"), { code: "42P01" }),
    "boom",
    null,
  ];
  for (const thrown of thrownErrors) {
    const { db } = fakeDb((text) => {
      if (text.includes("FROM conversations")) return { rows: [] };
      if (text.includes("INSERT INTO conversations")) throw thrown;
      return { rows: [order] };
    });

    await assert.rejects(
      () =>
        claimOrderIssue({
          db,
          orderId: "order-1",
          session: null,
          guestEmail: "guest@test.local",
        }),
      (error: unknown) => error === thrown,
      String(thrown),
    );
  }
});

test("link: sin email verificado → EMAIL_NOT_VERIFIED sin escribir", async () => {
  const { db, calls } = fakeDb(() => ({ rows: [] }));
  await assert.rejects(
    () =>
      linkGuestOrderToUser({
        db,
        orderId: "order-1",
        session: { userId: "user-1", role: "customer" },
        emailVerified: false,
      }),
    isBusinessError(EMAIL_NOT_VERIFIED),
  );
  assert.equal(calls.length, 0);
});

test("link: vincula el pedido guest y 404 si no había fila que actualizar", async () => {
  const updated = fakeDb(() => ({ rows: [{ id: "order-1" }] }));
  await linkGuestOrderToUser({
    db: updated.db,
    orderId: "order-1",
    session: { userId: "user-1", role: "reseller" },
    emailVerified: true,
  });
  assert.match(updated.calls[0].text, /UPDATE orders/);
  assert.deepEqual(updated.calls[0].params, ["order-1", "user-1", "reseller"]);

  const missing = fakeDb(() => ({ rows: [] }));
  await assert.rejects(
    () =>
      linkGuestOrderToUser({
        db: missing.db,
        orderId: "order-1",
        session: { userId: "user-1", role: "customer" },
        emailVerified: true,
      }),
    isBusinessError(ORDER_NOT_FOUND),
  );
});
