/**
 * Unit (sin PG) — mata mutantes de TTL, hash length, rowCount y release.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  assertSameIdempotencyRequest,
  hashIdempotencyRequest,
  IDEMPOTENCY_TTL_MS,
  lookupIdempotencyKey,
  saveIdempotencyKey,
} from "../../src/features/checkout/lib/idempotency.ts";
import {
  affectedRowCount,
  releaseStockForOrder,
  reserveOwnStock,
} from "../../src/features/checkout/lib/stock.ts";
import type { Queryable } from "../../src/features/product-detail/lib/price-fx.ts";
import {
  IDEMPOTENCY_CONFLICT,
  INSUFFICIENT_STOCK,
} from "../../src/lib/errors/codes.ts";
import { BusinessError } from "../../src/lib/errors/problem.ts";

function mockDb(
  query: (...args: unknown[]) => Promise<{ rows: unknown[]; rowCount: number | null }>,
): Queryable {
  return { query } as unknown as Queryable;
}

test("IDEMPOTENCY_TTL_MS es 24h exactas", () => {
  assert.equal(IDEMPOTENCY_TTL_MS, 86_400_000);
});

test("assertSameIdempotencyRequest: distinto length → CONFLICT", () => {
  const a = Buffer.from([1, 2, 3]);
  const b = Buffer.from([1, 2]);
  assert.throws(
    () => assertSameIdempotencyRequest(a, b),
    (e: unknown) => e instanceof BusinessError && e.code === IDEMPOTENCY_CONFLICT,
  );
});

test("hashIdempotencyRequest estable + assert same ok", () => {
  const h1 = hashIdempotencyRequest({ a: 1 });
  const h2 = hashIdempotencyRequest({ a: 1 });
  assert.equal(h1.length, 32);
  assertSameIdempotencyRequest(h1, h2);
});

test("saveIdempotencyKey: now inyectado fija expires_at = now + TTL", async () => {
  const now = new Date("2026-01-01T00:00:00.000Z");
  let saved: unknown[] | null = null;
  const db = mockDb(async (_sql: unknown, params?: unknown) => {
    saved = (params as unknown[] | undefined) ?? null;
    return { rows: [], rowCount: 0 };
  });
  await saveIdempotencyKey({
    db,
    scope: "s",
    key: "k",
    requestHash: Buffer.alloc(32, 1),
    response: { orderId: "o1" },
    now,
  });
  assert.ok(saved);
  const expiresAt = String(saved[5]);
  assert.equal(
    expiresAt,
    new Date(now.getTime() + IDEMPOTENCY_TTL_MS).toISOString(),
  );
});

test("saveIdempotencyKey: sin now usa reloj actual (+TTL)", async () => {
  const before = Date.now();
  let expiresIso = "";
  const db = mockDb(async (_sql: unknown, params?: unknown) => {
    expiresIso = String((params as unknown[] | undefined)?.[5] ?? "");
    return { rows: [], rowCount: 0 };
  });
  await saveIdempotencyKey({
    db,
    scope: "s",
    key: "k2",
    requestHash: Buffer.alloc(32, 2),
    response: { orderId: "o2" },
  });
  const after = Date.now();
  const expiresMs = Date.parse(expiresIso);
  assert.ok(Number.isFinite(expiresMs));
  assert.ok(expiresMs >= before + IDEMPOTENCY_TTL_MS - 1000);
  assert.ok(expiresMs <= after + IDEMPOTENCY_TTL_MS + 1000);
});

test("affectedRowCount: rowCount null cae a rows.length", () => {
  assert.equal(affectedRowCount({ rowCount: null, rows: [{}, {}] }), 2);
  assert.equal(affectedRowCount({ rowCount: 0, rows: [{}, {}] }), 0);
  assert.equal(affectedRowCount({ rowCount: 3, rows: [] }), 3);
});

test("lookupIdempotencyKey: vacío → null; fila → response+hash", async () => {
  const empty = mockDb(async () => ({ rows: [], rowCount: 0 }));
  assert.equal(
    await lookupIdempotencyKey({ db: empty, scope: "s", key: "missing" }),
    null,
  );

  const hash = Buffer.alloc(32, 9);
  const hit = mockDb(async () => ({
    rows: [{ request_hash: hash, response: { orderId: "o1" } }],
    rowCount: 1,
  }));
  const found = await lookupIdempotencyKey({
    db: hit,
    scope: "s",
    key: "k",
  });
  assert.ok(found);
  const response = found.response as { orderId: string };
  assert.equal(response.orderId, "o1");
  assert.ok(found.requestHash.equals(hash));
});

test("reserveOwnStock: rowCount null + rows cortos → INSUFFICIENT_STOCK", async () => {
  const db = mockDb(async () => ({ rowCount: null, rows: [{ id: "1" }] }));
  await assert.rejects(
    () =>
      reserveOwnStock({
        db,
        variantId: "v",
        orderItemId: "oi",
        quantity: 2,
        reservedUntil: new Date(),
      }),
    (e: unknown) => e instanceof BusinessError && e.code === INSUFFICIENT_STOCK,
  );
});

test("reserveOwnStock: rowCount === quantity OK (mata < → <= y if true)", async () => {
  const db = mockDb(async () => ({
    rowCount: 2,
    rows: [{ id: "1" }, { id: "2" }],
  }));
  await assert.doesNotReject(() =>
    reserveOwnStock({
      db,
      variantId: "v",
      orderItemId: "oi",
      quantity: 2,
      reservedUntil: new Date(),
    }),
  );
});

test("releaseStockForOrder: filtra orders.status expired|cancelled y devuelve affected", async () => {
  let sqlText = "";
  const db = mockDb(async (sql: unknown) => {
    sqlText = String(sql);
    return { rowCount: null, rows: [{ id: "a" }, { id: "b" }] };
  });
  const n = await releaseStockForOrder({ db, orderId: "ord-1" });
  assert.match(sqlText, /UPDATE\s+stock_units/i);
  assert.match(sqlText, /o\.status\s+IN\s*\(\s*'expired'\s*,\s*'cancelled'\s*\)/i);
  assert.equal(n, 2);
});
