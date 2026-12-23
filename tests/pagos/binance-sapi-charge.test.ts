/**
 * S3/S4/S5 — asignación transaccional de monto único + código de nota,
 * idempotencia al recargar/reintentar, exclusión 24 h/activos, agotamiento,
 * concurrencia real y contrato `PaymentView.noteCode` + `amountExpected` exacto.
 */
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { after, test } from "node:test";
import type { Pool, PoolClient } from "pg";
import {
  ensureSchemaOnce,
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
  withTestTransaction,
} from "../../scripts/pg-test-harness.mjs";
import { START_PAYMENT_FAILED } from "../../src/lib/errors/codes.ts";
import { BusinessError } from "../../src/lib/errors/problem.ts";
import { generateOpaqueToken } from "../../src/lib/tokens/opaque-token.ts";
import { startOrderPayment } from "../../src/features/checkout/lib/order-payment.ts";
import { readLastPayment } from "../../src/features/checkout/lib/order-read.ts";
import { allocateBinanceSapiCharge } from "../../src/features/payments/lib/binance-sapi-charge.ts";
import { suffixFromUniqueAmount } from "../../src/features/payments/lib/binance-sapi-amount.ts";
import { normalizeExpectedAmount } from "../../src/features/payments/lib/payment-amount.ts";
import { clearPublishedPaymentQrCache } from "../../src/features/payments/application/published-payment-qr-cache.ts";

const FIXED_QR_ENV = {
  CLOUDINARY_CLOUD_NAME: "demo-cloud",
  CLOUDINARY_API_KEY: "cloud-key",
  CLOUDINARY_API_SECRET: "cloud-secret",
  BINANCE_SAPI_API_KEY: "test-sapi-key",
  BINANCE_SAPI_API_SECRET: "test-sapi-secret",
};

let sharedPool: Pool | null = null;

async function testPool(): Promise<Pool> {
  if (!isHappyPathAvailable()) throw new Error("playnex_test no disponible");
  if (!sharedPool) {
    const url = resolveTestDatabaseUrl();
    assert.ok(url);
    ensureSchemaOnce(url);
    sharedPool = await openHarnessPool(url);
  }
  return sharedPool;
}

after(async () => {
  clearPublishedPaymentQrCache();
  if (sharedPool) await sharedPool.end();
});

function savepointPool(c: PoolClient): Pick<Pool, "query" | "connect"> {
  const wrapper = {
    query: (text: string, params?: unknown[]) => {
      if (text === "BEGIN") return c.query("SAVEPOINT binance_charge");
      if (text === "COMMIT") return c.query("RELEASE SAVEPOINT binance_charge");
      if (text === "ROLLBACK") return c.query("ROLLBACK TO SAVEPOINT binance_charge");
      return c.query(text, params);
    },
    release: () => {},
  };
  return {
    query: ((text: string, params?: unknown[]) => c.query(text, params)) as Pool["query"],
    connect: async () => wrapper as unknown as PoolClient,
  };
}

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

async function seedPublishedQr(
  c: PoolClient | Pool,
  opts?: { version?: number },
): Promise<{ versionId: string; userId: string }> {
  const user = await c.query<{ id: string }>(
    `INSERT INTO users (email, password_hash, role)
     VALUES ($1, 'x', 'admin') RETURNING id`,
    [`sapi-qr-${randomUUID()}@example.com`],
  );
  let versionNumber = opts?.version;
  if (versionNumber === undefined) {
    const max = await c.query<{ next: number }>(
      `SELECT COALESCE(MAX(version), 0) + 1 AS next
         FROM payment_qr_versions WHERE method_code = 'binance_pay'`,
    );
    versionNumber = max.rows[0]!.next;
  }
  const assetKey = `payments/sapi-qr-${randomUUID()}`;
  const sha = createHash("sha256").update(assetKey).digest();
  const version = await c.query<{ id: string }>(
    `INSERT INTO payment_qr_versions
      (method_code, version, status, public_id, format, width, height, bytes, sha256, created_by, published_by, published_at)
     VALUES ('binance_pay', $1, 'published', $2, 'png', 512, 512, 1024, $3, $4, $4, now())
     RETURNING id`,
    [versionNumber, assetKey, sha, user.rows[0]!.id],
  );
  return { versionId: version.rows[0]!.id, userId: user.rows[0]!.id };
}

async function seedOrder(
  c: PoolClient,
  opts?: { total?: string; currency?: "USD" | "BOB" },
): Promise<{ orderId: string; token: string; hash: Buffer }> {
  const { plaintext, hash } = generateOpaqueToken();
  const result = await c.query<{ id: string }>(
    `INSERT INTO orders (
       user_id, guest_email, buyer_type, access_token_hash, status,
       currency, subtotal, discount_total, total, expires_at, created_ip,
       price_audience, fx_rate_to_bob
     ) VALUES (
       NULL, 'guest@test.local', 'guest', $1, 'pending_payment',
       $2, $3::numeric, 0, $3::numeric, now() + interval '15 minutes', NULL,
       'client', 6.960000
     ) RETURNING id`,
    [hash, opts?.currency ?? "USD", opts?.total ?? "10.00"],
  );
  return { orderId: result.rows[0]!.id, token: plaintext, hash };
}

function scriptedInts(values: number[]): (maxExclusive: number) => number {
  let i = 0;
  return (maxExclusive: number) => {
    const value = values[i] ?? 0;
    i += 1;
    assert.ok(value >= 0 && value < maxExclusive, `valor ${value} fuera de ${maxExclusive}`);
    return value;
  };
}

const gated = !isHappyPathAvailable();

test(
  "S4/S5: fixed_qr asigna monto único de 5 decimales y código; recargar devuelve el mismo pago",
  { skip: gated },
  async () => {
    const pool = await testPool();
    clearPublishedPaymentQrCache();
    try {
      await withTestTransaction(pool, async (c) => {
        await c.query(
          `INSERT INTO payment_methods (code, display_name, currency, is_enabled)
           VALUES ('binance_pay', 'Binance Pay', 'USDT', true)
           ON CONFLICT (code) DO UPDATE SET is_enabled = true`,
        );
        await c.query(
          `UPDATE payment_qr_versions SET status = 'archived', archived_at = now()
            WHERE method_code = 'binance_pay' AND status = 'published'`,
        );
        await seedPublishedQr(c);
        const first = await seedOrder(c, { total: "10.00" });
        const second = await seedOrder(c, { total: "10.00" });

        await withEnvAsync(FIXED_QR_ENV, async () => {
          const deps = { pool: savepointPool(c) };
          const p1 = await startOrderPayment(deps, {
            token: first.token,
            methodCode: "binance_pay",
            correlationId: randomUUID(),
          });

          assert.equal(p1.methodCode, "binance_pay");
          assert.equal(p1.currency, "USD");
          assert.match(p1.amountExpected, /^10\.00\d{1,3}$/);
          const p1Suffix = suffixFromUniqueAmount("10.00", p1.amountExpected);
          assert.ok(p1Suffix !== null && p1Suffix >= 1 && p1Suffix <= 999);
          assert.ok(p1.noteCode !== null);
          assert.match(p1.noteCode, /^[ABCDEFGHJKMNPQRSTVWXYZ23456789]{5}$/);
          assert.ok(p1.fixedQr !== null);
          assert.equal("raw_confirmation" in p1, false);

          const orderRow = await c.query<{ total: string }>(
            `SELECT total::text AS total FROM orders WHERE id = $1`,
            [first.orderId],
          );
          assert.equal(orderRow.rows[0]!.total, "10.00");
          const payRow = await c.query<{
            amount_expected: string;
            note_code: string | null;
          }>(
            `SELECT amount_expected::text AS amount_expected, note_code
               FROM payments WHERE id = $1`,
            [p1.paymentId],
          );
          assert.equal(payRow.rows[0]!.note_code, p1.noteCode);
          assert.equal(
            normalizeExpectedAmount(payRow.rows[0]!.amount_expected),
            p1.amountExpected,
          );

          const reload = await startOrderPayment(deps, {
            token: first.token,
            methodCode: "binance_pay",
            correlationId: randomUUID(),
          });
          assert.equal(reload.paymentId, p1.paymentId);
          assert.equal(reload.amountExpected, p1.amountExpected);
          assert.equal(reload.noteCode, p1.noteCode);
          const count1 = await c.query<{ n: number }>(
            `SELECT count(*)::int AS n FROM payments WHERE order_id = $1`,
            [first.orderId],
          );
          assert.equal(count1.rows[0]!.n, 1);

          const read = await readLastPayment(
            {
              query: ((text: string, params?: unknown[]) =>
                c.query(text, params)) as PoolClient["query"],
            },
            first.orderId,
          );
          assert.equal(read?.amountExpected, p1.amountExpected);
          assert.equal(read?.noteCode, p1.noteCode);

          const p2 = await startOrderPayment(deps, {
            token: second.token,
            methodCode: "binance_pay",
            correlationId: randomUUID(),
          });
          assert.notEqual(p2.amountExpected, p1.amountExpected);
          assert.notEqual(p2.noteCode, p1.noteCode);
          assert.match(p2.amountExpected, /^10\.00\d{1,3}$/);
        });
      });
    } finally {
      clearPublishedPaymentQrCache();
    }
  },
);

test(
  "S3: exclusión de montos/códigos usados, sondeo y ventana de 24 h",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      const order = await seedOrder(c, { total: "10.00" });

      async function freshPayment(): Promise<string> {
        const res = await c.query<{ id: string }>(
          `INSERT INTO payments (
             order_id, method_code, status, currency, amount_expected, amount_bob, expires_at
           ) VALUES ($1, 'binance_pay', 'failed', 'USD', 10.00, 69.60, now() + interval '15 minutes')
           RETURNING id`,
          [order.orderId],
        );
        return res.rows[0]!.id;
      }

      const p1 = await freshPayment();
      const r1 = await allocateBinanceSapiCharge(c, {
        paymentId: p1,
        baseAmount: "10.00",
        nextInt: scriptedInts([41, 0, 0, 0, 0, 0]),
      });
      assert.deepEqual(r1, { amountExpected: "10.00042", noteCode: "AAAAA" });

      const p2 = await freshPayment();
      const r2 = await allocateBinanceSapiCharge(c, {
        paymentId: p2,
        baseAmount: "10.00",
        nextInt: scriptedInts([41, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1]),
      });
      assert.deepEqual(r2, { amountExpected: "10.00043", noteCode: "AAAAB" });

      // Pago viejo (>24 h) y fallido: su monto/código quedan libres.
      const oldOrder = await seedOrder(c, { total: "20.00" });
      await c.query(
        `INSERT INTO payments (
           order_id, method_code, status, currency, amount_expected, amount_bob,
           note_code, expires_at, created_at
         ) VALUES ($1, 'binance_pay', 'failed', 'USD', 20.00042, 69.60, 'BBBBB',
                   now() - interval '25 hours', now() - interval '25 hours')`,
        [oldOrder.orderId],
      );
      const oldTarget = await c.query<{ id: string }>(
        `INSERT INTO payments (
           order_id, method_code, status, currency, amount_expected, amount_bob, expires_at
         ) VALUES ($1, 'binance_pay', 'failed', 'USD', 20.00, 69.60, now() + interval '15 minutes')
         RETURNING id`,
        [oldOrder.orderId],
      );
      const r3 = await allocateBinanceSapiCharge(c, {
        paymentId: oldTarget.rows[0]!.id,
        baseAmount: "20.00",
        // sufijo 41→42 (libre); código BBBBB (índice 1 = B)
        nextInt: scriptedInts([41, 1, 1, 1, 1, 1]),
      });
      assert.deepEqual(r3, { amountExpected: "20.00042", noteCode: "BBBBB" });

      // Pago activo aunque tenga >48 h: bloquea monto y código.
      const activeOrder = await seedOrder(c, { total: "30.00" });
      await c.query(
        `INSERT INTO payments (
           order_id, method_code, status, currency, amount_expected, amount_bob,
           note_code, expires_at, created_at
         ) VALUES ($1, 'binance_pay', 'pending', 'USD', 30.00042, 69.60, 'CCCCC',
                   now() + interval '15 minutes', now() - interval '48 hours')`,
        [activeOrder.orderId],
      );
      const activeTarget = await c.query<{ id: string }>(
        `INSERT INTO payments (
           order_id, method_code, status, currency, amount_expected, amount_bob, expires_at
         ) VALUES ($1, 'binance_pay', 'failed', 'USD', 30.00, 69.60, now() + interval '15 minutes')
         RETURNING id`,
        [activeOrder.orderId],
      );
      const r4 = await allocateBinanceSapiCharge(c, {
        paymentId: activeTarget.rows[0]!.id,
        baseAmount: "30.00",
        // sufijo 41→42 (ocupado) →43; CCCCC (ocupado) → CCCCD (índice 3 = D)
        nextInt: scriptedInts([
          41, 2, 2, 2, 2, 2, 2, 2, 2, 2, 3,
        ]),
      });
      assert.deepEqual(r4, {
        amountExpected: "30.00043",
        noteCode: "CCCCD",
      });
    });
  },
);

test(
  "S3: si se agotan los 999 montos del precio falla START_PAYMENT_FAILED sin crear pago",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      const order = await seedOrder(c, { total: "10.00" });
      await c.query(
        `INSERT INTO payments (
           order_id, method_code, status, currency, amount_expected, amount_bob,
           note_code, expires_at
         )
         SELECT $1, 'binance_pay', 'failed', 'USD',
                (10 + g::numeric / 100000)::numeric(20,8),
                69.60, 'ABCDE', now() + interval '15 minutes'
         FROM generate_series(1, 999) AS g`,
        [order.orderId],
      );
      const target = await c.query<{ id: string }>(
        `INSERT INTO payments (
           order_id, method_code, status, currency, amount_expected, amount_bob, expires_at
         ) VALUES ($1, 'binance_pay', 'pending', 'USD', 10.00, 69.60, now() + interval '15 minutes')
         RETURNING id`,
        [order.orderId],
      );
      const warnings: string[] = [];
      const originalWarn = console.warn;
      console.warn = (...args: unknown[]) => {
        warnings.push(args.map(String).join(" "));
      };
      try {
        await assert.rejects(
          () =>
            allocateBinanceSapiCharge(c, {
              paymentId: target.rows[0]!.id,
              baseAmount: "10.00",
            }),
          (err: unknown) =>
            err instanceof BusinessError && err.code === START_PAYMENT_FAILED,
        );
      } finally {
        console.warn = originalWarn;
      }
      assert.ok(
        warnings.some((line) => line.includes("binance_amount_exhausted")),
        "debe loguear binance_amount_exhausted",
      );
      const untouched = await c.query<{ amount_expected: string; note_code: string | null }>(
        `SELECT amount_expected::text AS amount_expected, note_code
           FROM payments WHERE id = $1`,
        [target.rows[0]!.id],
      );
      assert.equal(untouched.rows[0]!.amount_expected, "10.00000000");
      assert.equal(untouched.rows[0]!.note_code, null);
    });
  },
);

test(
  "S3 concurrencia real: N creaciones simultáneas del mismo precio → N montos y códigos distintos",
  { skip: gated },
  async () => {
    const pool = await testPool();
    const N = 5;
    const orderIds: string[] = [];
    const tokens: string[] = [];
    let createdQr: { versionId: string; userId: string } | null = null;
    let previousPublished: { id: string; archived_at: Date | null } | null = null;
    const setup = await pool.connect();
    try {
      await setup.query("BEGIN");
      await setup.query(
        `INSERT INTO payment_methods (code, display_name, currency, is_enabled)
         VALUES ('binance_pay', 'Binance Pay', 'USDT', true)
         ON CONFLICT (code) DO UPDATE SET is_enabled = true`,
      );
      const prev = await setup.query<{ id: string; archived_at: Date | null }>(
        `SELECT id, archived_at FROM payment_qr_versions
          WHERE method_code = 'binance_pay' AND status = 'published'`,
      );
      previousPublished = prev.rows[0] ?? null;
      const maxVersion = await setup.query<{ v: number }>(
        `SELECT COALESCE(MAX(version), 0)::int AS v
           FROM payment_qr_versions WHERE method_code = 'binance_pay'`,
      );
      await setup.query(
        `UPDATE payment_qr_versions SET status = 'archived', archived_at = now()
          WHERE method_code = 'binance_pay' AND status = 'published'`,
      );
      createdQr = await seedPublishedQr(setup, { version: maxVersion.rows[0]!.v + 1 });
      for (let i = 0; i < N; i += 1) {
        const seeded = await seedOrder(setup, { total: "25.00" });
        orderIds.push(seeded.orderId);
        tokens.push(seeded.token);
      }
      await setup.query("COMMIT");
    } catch (err) {
      await setup.query("ROLLBACK").catch(() => {});
      throw err;
    } finally {
      setup.release();
    }

    clearPublishedPaymentQrCache();
    try {
      const payments = await withEnvAsync(FIXED_QR_ENV, () =>
        Promise.all(
          tokens.map((token) =>
            startOrderPayment(
              { pool },
              {
                token,
                methodCode: "binance_pay",
                correlationId: randomUUID(),
              },
            ),
          ),
        ),
      );
      assert.equal(payments.length, N);
      const amounts = new Set(payments.map((p) => p.amountExpected));
      const codes = new Set(payments.map((p) => p.noteCode));
      assert.equal(amounts.size, N, "todos los montos deben ser distintos");
      assert.equal(codes.size, N, "todos los códigos deben ser distintos");
      for (const p of payments) {
        assert.match(p.amountExpected, /^25\.00\d{1,3}$/);
        assert.match(p.noteCode ?? "", /^[ABCDEFGHJKMNPQRSTVWXYZ23456789]{5}$/);
      }
      const check = await pool.connect();
      try {
        const counts = await check.query<{ order_id: string; n: number }>(
          `SELECT order_id, count(*)::int AS n
             FROM payments WHERE order_id = ANY($1::uuid[])
             GROUP BY order_id`,
          [orderIds],
        );
        assert.equal(counts.rows.length, N);
        for (const row of counts.rows) assert.equal(row.n, 1);
      } finally {
        check.release();
      }
    } finally {
      clearPublishedPaymentQrCache();
      const cleanup = await pool.connect();
      try {
        await cleanup.query("BEGIN");
        if (orderIds.length > 0) {
          await cleanup.query(`DELETE FROM payments WHERE order_id = ANY($1::uuid[])`, [
            orderIds,
          ]);
          await cleanup.query(`DELETE FROM orders WHERE id = ANY($1::uuid[])`, [orderIds]);
        }
        if (createdQr !== null) {
          await cleanup.query(
            `ALTER TABLE payment_qr_versions DISABLE TRIGGER trg_payment_qr_versions_immutable`,
          );
          try {
            await cleanup.query(`DELETE FROM payment_qr_versions WHERE id = $1`, [
              createdQr.versionId,
            ]);
          } finally {
            await cleanup.query(
              `ALTER TABLE payment_qr_versions ENABLE TRIGGER trg_payment_qr_versions_immutable`,
            );
          }
          await cleanup.query(`DELETE FROM users WHERE id = $1`, [createdQr.userId]);
        }
        if (previousPublished !== null) {
          await cleanup.query(
            `UPDATE payment_qr_versions SET status = 'published', archived_at = $2 WHERE id = $1`,
            [previousPublished.id, previousPublished.archived_at],
          );
        }
        await cleanup.query("COMMIT");
      } catch (error) {
        await cleanup.query("ROLLBACK").catch(() => {});
        throw error;
      } finally {
        cleanup.release();
      }
    }
  },
);
