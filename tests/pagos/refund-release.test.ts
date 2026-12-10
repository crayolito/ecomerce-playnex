/**
 * U2 — compuerta antifraude (AC-R-24): regla pura, elección de la decisión
 * efectiva y adapter real de Antifraude contra `fraud_decisions`.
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
import {
  createAntifraudOrderReleasePort,
  pickLatestDecision,
} from "../../src/features/antifraud/adapters/order-release-port.ts";
import type { TerminalDecision } from "../../src/features/antifraud/data/fraud-decisions.ts";
import {
  isReleasedForRefund,
  type FraudDecisionKind,
  type FraudOutcome,
} from "../../src/features/payments/lib/refund-state.ts";

test("isReleasedForRefund: tabla completa de decisión efectiva", () => {
  const kinds: FraudDecisionKind[] = [
    "assessment",
    "skipped",
    "assessment_failed",
    "approved",
    "delay_released",
    "rejected",
  ];
  const outcomes: Array<FraudOutcome | null> = ["normal", "demora", "retencion", null];
  for (const kind of kinds) {
    for (const outcome of outcomes) {
      const expected =
        kind === "approved" ||
        kind === "delay_released" ||
        ((kind === "assessment" || kind === "skipped") && outcome === "normal");
      assert.equal(
        isReleasedForRefund({ latest: { kind, outcome } }),
        expected,
        `${kind}/${String(outcome)}`,
      );
    }
  }
  assert.equal(isReleasedForRefund({ latest: null }), false);
});

function decision(
  id: string,
  kind: FraudDecisionKind,
  createdAt: string,
): TerminalDecision {
  return { id, kind, outcome: null, created_at: createdAt };
}

test("pickLatestDecision: gana la fila más reciente; empate por id", () => {
  const older = decision("0190-aaaa", "assessment", "2026-12-10 10:00:00+00");
  const newer = decision("0190-bbbb", "rejected", "2026-12-10 10:01:00+00");
  assert.equal(pickLatestDecision(older, null), older);
  assert.equal(pickLatestDecision(null, newer), newer);
  assert.equal(pickLatestDecision(null, null), null);
  assert.equal(pickLatestDecision(older, newer), newer);
  assert.equal(pickLatestDecision(newer, older), newer);

  const tiedA = decision("0190-cccc", "assessment", "2026-12-10 10:02:00+00");
  const tiedB = decision("0190-dddd", "approved", "2026-12-10 10:02:00+00");
  assert.equal(pickLatestDecision(tiedA, tiedB), tiedB);
  assert.equal(pickLatestDecision(tiedB, tiedA), tiedB);
});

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
  if (sharedPool) await sharedPool.end();
});

async function seedOrder(c: PoolClient): Promise<string> {
  const hash = createHash("sha256").update(randomUUID()).digest();
  const row = await c.query<{ id: string }>(
    `INSERT INTO orders (
       user_id, guest_email, buyer_type, access_token_hash, status,
       currency, subtotal, discount_total, total, expires_at,
       price_audience, fx_rate_to_bob
     ) VALUES (
       NULL, $1, 'guest', $2, 'paid',
       'BOB', 10, 0, 10, now() + interval '20 minutes',
       'client', '6.960000'
     ) RETURNING id`,
    [`rel-${randomUUID().slice(0, 8)}@example.com`, hash],
  );
  return row.rows[0].id;
}

async function seedDecision(
  c: PoolClient,
  orderId: string,
  kind: FraudDecisionKind,
  outcome: FraudOutcome | null,
  createdAtSql: string,
): Promise<void> {
  await c.query(
    `INSERT INTO fraud_decisions (order_id, kind, outcome, reason, created_at)
     VALUES ($1, $2, $3, $4, ${createdAtSql})`,
    [orderId, kind, outcome, kind === "rejected" ? "prueba" : null],
  );
}

const gated = !isHappyPathAvailable();

test(
  "AC-R-24: adapter real — sin decisión ⇒ no liberado",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      const orderId = await seedOrder(c);
      assert.equal(
        await createAntifraudOrderReleasePort().isReleasedForRefund(c, orderId),
        false,
      );
    });
  },
);

test(
  "AC-R-24: adapter real — evaluación normal/skipped libera; demora y failed no",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      const port = createAntifraudOrderReleasePort();
      const normal = await seedOrder(c);
      await seedDecision(c, normal, "assessment", "normal", "now()");
      assert.equal(await port.isReleasedForRefund(c, normal), true);

      const skipped = await seedOrder(c);
      await seedDecision(c, skipped, "skipped", "normal", "now()");
      assert.equal(await port.isReleasedForRefund(c, skipped), true);

      const demora = await seedOrder(c);
      await seedDecision(c, demora, "assessment", "demora", "now()");
      assert.equal(await port.isReleasedForRefund(c, demora), false);

      const failed = await seedOrder(c);
      await seedDecision(c, failed, "assessment_failed", "retencion", "now()");
      assert.equal(await port.isReleasedForRefund(c, failed), false);
    });
  },
);

test(
  "AC-R-24: adapter real — la resolución posterior manda (approved/rejected/delay)",
  { skip: gated },
  async () => {
    const pool = await testPool();
    await withTestTransaction(pool, async (c) => {
      const port = createAntifraudOrderReleasePort();

      const approved = await seedOrder(c);
      await seedDecision(c, approved, "assessment", "demora", "now()");
      await seedDecision(c, approved, "approved", null, "now() + interval '1 second'");
      assert.equal(await port.isReleasedForRefund(c, approved), true);

      const rejected = await seedOrder(c);
      await seedDecision(c, rejected, "assessment", "normal", "now()");
      await seedDecision(c, rejected, "rejected", null, "now() + interval '1 second'");
      assert.equal(await port.isReleasedForRefund(c, rejected), false);

      const delayReleased = await seedOrder(c);
      await seedDecision(
        c,
        delayReleased,
        "delay_released",
        null,
        "now() + interval '1 second'",
      );
      assert.equal(await port.isReleasedForRefund(c, delayReleased), true);
    });
  },
);
