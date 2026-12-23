/**
 * Admin antifraude (APPLY-A/A4): settings, cola de revisión, approve y
 * reject→refund en la misma TX (AC-A1–A5, AC-GO1).
 * Authz → RL → validación → TX {mutación + audit_log} vía `runAdminMutation`.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import type { Pool, PoolClient } from "pg";
import {
  ensureSchemaOnce,
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
  withTestTransaction,
} from "../../scripts/pg-test-harness.mjs";
import type { AdminDeps } from "../../src/features/admin/data/admin-mutation.ts";
import { fraudAdminCommands } from "../../src/features/antifraud/admin/commands.ts";
import { processOrderPaid } from "../../src/features/antifraud/application/process-order-paid.ts";

let sharedPool: Pool | null = null;

async function testPool(): Promise<Pool> {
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

/** `pool` con BEGIN/COMMIT/ROLLBACK → savepoints dentro de la TX del test. */
function savepointPool(c: PoolClient): AdminDeps["pool"] {
  const wrapper = {
    query: (text: string, params?: unknown[]) => {
      if (text === "BEGIN") return c.query("SAVEPOINT fraud_admin");
      if (text === "COMMIT") return c.query("RELEASE SAVEPOINT fraud_admin");
      if (text === "ROLLBACK") return c.query("ROLLBACK TO SAVEPOINT fraud_admin");
      return c.query(text, params);
    },
    release: () => {},
  };
  return {
    connect: async () => wrapper,
    query: (text: string, params?: unknown[]) => c.query(text, params),
  } as unknown as AdminDeps["pool"];
}

const ADMIN_ID = randomUUID();

function depsFor(c: PoolClient, role: "admin" | "customer"): AdminDeps {
  return {
    getSession: async () => ({ userId: ADMIN_ID, role }),
    getIp: async () => "203.0.113.7",
    pool: savepointPool(c),
    invalidate: () => {},
  };
}

async function seedAdmin(c: PoolClient): Promise<string> {
  await c.query(
    `INSERT INTO users (id, email, password_hash, role)
     VALUES ($1, $2, 'x', 'admin')
     ON CONFLICT (id) DO NOTHING`,
    [ADMIN_ID, `admin-${ADMIN_ID}@test.local`],
  );
  return ADMIN_ID;
}

async function seedPaidOrder(
  c: PoolClient,
  withPayment = true,
): Promise<{ orderId: string; paymentId: string | null }> {
  const created = await c.query<{ id: string }>(
    `INSERT INTO orders (
       guest_email, buyer_type, status, currency, subtotal, discount_total,
       total, price_audience, fx_rate_to_bob, paid_at
     ) VALUES ($1, 'guest', 'paid', 'BOB', 100, 0, 100, 'client', 6.960000, now())
     RETURNING id`,
    [`buyer-${randomUUID()}@test.local`],
  );
  const orderId = created.rows[0].id;
  // AC-R-22: el refund de rechazo es por ítem, así que el pedido necesita línea.
  const productId = randomUUID();
  await c.query(
    `INSERT INTO products (id, title, slug, status) VALUES ($1, $2, $3, 'active')`,
    [productId, `P ${productId}`, `p-${productId}`],
  );
  const variantId = randomUUID();
  await c.query(
    `INSERT INTO product_variants
       (id, product_id, name, fulfillment_type, price_mode, list_price, is_enabled)
     VALUES ($1, $2, 'v', 'own_stock', 'fixed', 100, true)`,
    [variantId, productId],
  );
  await c.query(
    `INSERT INTO order_items (
       order_id, variant_id, product_title, variant_name, fulfillment_type,
       quantity, list_price, unit_price, line_total
     ) VALUES ($1, $2, 'P', 'v', 'own_stock', 1, 100, 100, 100)`,
    [orderId, variantId],
  );
  if (!withPayment) return { orderId, paymentId: null };
  const payment = await c.query<{ id: string }>(
    `INSERT INTO payments (
       order_id, method_code, status, currency, amount_expected, amount_bob,
       confirmed_at, amount_received
     ) VALUES ($1, 'qr_bob', 'confirmed', 'BOB', 100, 100, now(), 100)
     RETURNING id`,
    [orderId],
  );
  return { orderId, paymentId: payment.rows[0].id };
}

async function holdOrder(
  c: PoolClient,
  settingsSql: string,
): Promise<{ orderId: string; paymentId: string | null }> {
  await c.query(settingsSql);
  const seeded = await seedPaidOrder(c);
  const out = await processOrderPaid(c, {
    orderId: seeded.orderId,
    paymentId: seeded.paymentId,
  });
  assert.equal(out.status, "assessed");
  assert.equal(out.status === "assessed" && out.outcome, "retencion");
  return seeded;
}

const HOLD_SETTINGS = `UPDATE fraud_settings
  SET enabled = true, high_value_threshold_bob = 500,
      manual_review_threshold_bob = 2000,
      high_value_threshold_usd = 72, manual_review_threshold_usd = 300,
      score_delay_at = 0, score_hold_at = 20
  WHERE id = true`;

const validSettings = {
  enabled: true,
  highValueThresholdUsd: "72.00",
  manualReviewThresholdUsd: "300.00",
  highValueThresholdBob: "500.00",
  manualReviewThresholdBob: "2000.00",
  delayMinutes: 30,
  scoreDelayAt: 31,
  scoreHoldAt: 51,
  points: {
    highValue: 30,
    manualReview: 20,
    newAccount: 20,
    firstPurchase: 10,
    burst: 15,
    crypto: 5,
    ipBlocked: 0,
    disposableEmail: 0,
    multiAccount: 0,
  },
  newAccountMaxHours: 24,
  burstWindowMinutes: 60,
  burstCount: 3,
  blockIpEnabled: false,
  blockDisposableEmailEnabled: false,
  multiAccountEnabled: false,
  fingerprintEnabled: false,
  maxAccountsPerIp24h: 3,
  maxAccountsPerFingerprint: 1,
  multiAccountWindowHours: 24,
};

test("AC-A1 settings inválidos (habilitar sin umbrales) → FRAUD_SETTINGS_INVALID sin escribir", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  await withTestTransaction(await testPool(), async (c) => {
    await seedAdmin(c);
    await c.query(`UPDATE fraud_settings SET enabled = false WHERE id = true`);

    const out = await fraudAdminCommands(depsFor(c, "admin")).updateSettings({
      ...validSettings,
      enabled: true,
      highValueThresholdUsd: null,
    });
    assert.equal(out.ok, false);
    if (out.ok) return;
    assert.equal(out.error.code, "FRAUD_SETTINGS_INVALID");

    const row = await c.query<{ enabled: boolean }>(
      `SELECT enabled FROM fraud_settings WHERE id = true`,
    );
    assert.equal(row.rows[0].enabled, false);
  });
});

test("AC-A1 settings válidos → update + audit_log con actor admin", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  await withTestTransaction(await testPool(), async (c) => {
    const adminId = await seedAdmin(c);

    const out = await fraudAdminCommands(depsFor(c, "admin")).updateSettings(validSettings);
    assert.equal(out.ok, true, JSON.stringify(out));

    const row = await c.query<{ enabled: boolean; updated_by: string }>(
      `SELECT enabled, updated_by FROM fraud_settings WHERE id = true`,
    );
    assert.equal(row.rows[0].enabled, true);
    assert.equal(row.rows[0].updated_by, adminId);

    const audit = await c.query<{ action: string; actor_user_id: string }>(
      `SELECT action, actor_user_id FROM audit_log
       WHERE action = 'antifraud.settings.update'`,
    );
    assert.equal(audit.rows.length, 1);
    assert.equal(audit.rows[0].actor_user_id, adminId);
  });
});

test("AC-A5 no-admin no muta nada y no aprende el shape", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  await withTestTransaction(await testPool(), async (c) => {
    await seedAdmin(c);
    const out = await fraudAdminCommands(depsFor(c, "customer")).updateSettings(validSettings);
    assert.equal(out.ok, false);
    if (out.ok) return;
    assert.equal(out.error.code, "FORBIDDEN");
    const row = await c.query<{ enabled: boolean }>(
      `SELECT enabled FROM fraud_settings WHERE id = true`,
    );
    assert.equal(row.rows[0].enabled, false);
  });
});

test("AC-A2 approve → release via approve; segundo approve no duplica", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  await withTestTransaction(await testPool(), async (c) => {
    await seedAdmin(c);
    const { orderId } = await holdOrder(c, HOLD_SETTINGS);

    const commands = fraudAdminCommands(depsFor(c, "admin"));
    const first = await commands.approve({ orderId });
    assert.equal(first.ok, true, JSON.stringify(first));

    const release = await c.query<{ payload: { via: string }; status: string }>(
      `SELECT payload, status FROM jobs WHERE dedup_key = $1`,
      [`order.release:${orderId}`],
    );
    assert.equal(release.rows.length, 1);
    assert.equal(release.rows[0].payload.via, "approve");

    const second = await commands.approve({ orderId });
    assert.equal(second.ok, true);
    const releases = await c.query(`SELECT 1 FROM jobs WHERE dedup_key = $1`, [
      `order.release:${orderId}`,
    ]);
    assert.equal(releases.rows.length, 1);
    const resolutions = await c.query(
      `SELECT 1 FROM fraud_decisions
       WHERE order_id = $1 AND kind IN ('approved', 'rejected', 'delay_released')`,
      [orderId],
    );
    assert.equal(resolutions.rows.length, 1);
  });
});

test("AC-A2 approve sobre pedido normal → FRAUD_NOT_IN_HOLD", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  await withTestTransaction(await testPool(), async (c) => {
    await seedAdmin(c);
    await c.query(
      `UPDATE fraud_settings
       SET enabled = true, high_value_threshold_bob = 500, manual_review_threshold_bob = 2000,
           high_value_threshold_usd = 72, manual_review_threshold_usd = 300
       WHERE id = true`,
    );
    const { orderId, paymentId } = await seedPaidOrder(c);
    await processOrderPaid(c, { orderId, paymentId });

    const out = await fraudAdminCommands(depsFor(c, "admin")).approve({ orderId });
    assert.equal(out.ok, false);
    if (out.ok) return;
    assert.equal(out.error.code, "FRAUD_NOT_IN_HOLD");
  });
});

test("AC-A3 reject exige motivo", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  await withTestTransaction(await testPool(), async (c) => {
    await seedAdmin(c);
    const { orderId } = await holdOrder(c, HOLD_SETTINGS);

    const out = await fraudAdminCommands(depsFor(c, "admin")).reject({
      orderId,
      reason: "  ",
    });
    assert.equal(out.ok, false);
    if (out.ok) return;
    assert.equal(out.error.code, "FRAUD_REASON_REQUIRED");
  });
});

test("AC-A3 reject → decisión + pedido cancelado + refund en la misma TX", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  await withTestTransaction(await testPool(), async (c) => {
    const adminId = await seedAdmin(c);
    const { orderId } = await holdOrder(c, HOLD_SETTINGS);

    const out = await fraudAdminCommands(depsFor(c, "admin")).reject({
      orderId,
      reason: "documento sospechoso",
    });
    assert.equal(out.ok, true, JSON.stringify(out));
    if (!out.ok) return;
    assert.ok(out.data.refundId.length > 0);
    assert.equal(out.data.refundDestination, "original_method");

    const order = await c.query<{ status: string }>(
      `SELECT status FROM orders WHERE id = $1`,
      [orderId],
    );
    assert.equal(order.rows[0].status, "cancelled");

    const decision = await c.query<{ kind: string; reason: string; actor_user_id: string }>(
      `SELECT kind, reason, actor_user_id FROM fraud_decisions
       WHERE order_id = $1 AND kind = 'rejected'`,
      [orderId],
    );
    assert.equal(decision.rows.length, 1);
    assert.equal(decision.rows[0].reason, "documento sospechoso");
    assert.equal(decision.rows[0].actor_user_id, adminId);

    const refund = await c.query<{ destination: string; status: string }>(
      `SELECT destination, status FROM refunds WHERE id = $1`,
      [out.data.refundId],
    );
    assert.equal(refund.rows[0].destination, "original_method");
    // AC-R-22: el rechazo de hold deja el reembolso automático en `done`.
    assert.equal(refund.rows[0].status, "done");
  });
});

test("AC-A3 segundo reject no duplica decisión ni refund", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  await withTestTransaction(await testPool(), async (c) => {
    await seedAdmin(c);
    const { orderId } = await holdOrder(c, HOLD_SETTINGS);
    const commands = fraudAdminCommands(depsFor(c, "admin"));

    await commands.reject({ orderId, reason: "fraude confirmado" });
    const second = await commands.reject({ orderId, reason: "fraude confirmado" });
    assert.equal(second.ok, true);

    const decisions = await c.query(
      `SELECT 1 FROM fraud_decisions WHERE order_id = $1 AND kind = 'rejected'`,
      [orderId],
    );
    assert.equal(decisions.rows.length, 1);
    const refunds = await c.query(`SELECT 1 FROM refunds WHERE order_id = $1`, [orderId]);
    assert.equal(refunds.rows.length, 1);
  });
});

test("AC-A4 cola de revisión lista hold y excluye normales/resueltos", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  await withTestTransaction(await testPool(), async (c) => {
    await seedAdmin(c);
    const hold = await holdOrder(c, HOLD_SETTINGS);

    await c.query(
      `UPDATE fraud_settings
       SET enabled = true, high_value_threshold_bob = 500, manual_review_threshold_bob = 2000,
           high_value_threshold_usd = 72, manual_review_threshold_usd = 300,
           score_delay_at = 31, score_hold_at = 51
       WHERE id = true`,
    );
    const normal = await seedPaidOrder(c);
    await processOrderPaid(c, { orderId: normal.orderId, paymentId: normal.paymentId });

    const commands = fraudAdminCommands(depsFor(c, "admin"));
    const queue = await commands.listQueue();
    assert.equal(queue.ok, true);
    if (!queue.ok) return;
    const ids = queue.data.map((row) => row.orderId);
    assert.ok(ids.includes(hold.orderId));
    assert.ok(!ids.includes(normal.orderId));
    assert.ok(!("email" in (queue.data[0] ?? {})));

    await commands.approve({ orderId: hold.orderId });
    const after = await commands.listQueue();
    assert.equal(after.ok, true);
    if (!after.ok) return;
    assert.ok(!after.data.some((row) => row.orderId === hold.orderId));
  });
});

test("AC-B8 listas admin: alta/listado/baja con audit_log y actor admin", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  await withTestTransaction(await testPool(), async (c) => {
    const adminId = await seedAdmin(c);
    const commands = fraudAdminCommands(depsFor(c, "admin"));

    const added = await commands.addBlockedIp({
      ip: "203.0.113.90",
      reason: "abuso",
    });
    assert.equal(added.ok, true, JSON.stringify(added));

    const domain = await commands.addBlockedDomain({ domain: "Desechable.TEST" });
    assert.equal(domain.ok, true, JSON.stringify(domain));
    if (domain.ok) assert.equal(domain.data.domain, "desechable.test");

    const lists = await commands.listBlockedLists();
    assert.equal(lists.ok, true);
    if (!lists.ok) return;
    assert.ok(lists.data.ips.some((row) => row.ip === "203.0.113.90"));
    assert.ok(lists.data.domains.some((row) => row.domain === "desechable.test"));

    const audits = await c.query<{ action: string; actor_user_id: string }>(
      `SELECT action, actor_user_id FROM audit_log
       WHERE action IN ('antifraud.blocked_ip.add', 'antifraud.blocked_domain.add')
       ORDER BY action`,
    );
    assert.deepEqual(
      audits.rows.map((row) => row.action),
      ["antifraud.blocked_domain.add", "antifraud.blocked_ip.add"],
    );
    for (const row of audits.rows) assert.equal(row.actor_user_id, adminId);

    const removed = await commands.removeBlockedIp({ ip: "203.0.113.90" });
    assert.equal(removed.ok, true, JSON.stringify(removed));
    const after = await commands.listBlockedLists();
    assert.equal(after.ok, true);
    if (after.ok) {
      assert.ok(!after.data.ips.some((row) => row.ip === "203.0.113.90"));
    }
  });
});

test("AC-B8 listas admin: no-admin, duplicado, entrada ausente y validación", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  await withTestTransaction(await testPool(), async (c) => {
    await seedAdmin(c);

    const forbidden = await fraudAdminCommands(depsFor(c, "customer")).addBlockedIp({
      ip: "203.0.113.91",
    });
    assert.equal(forbidden.ok, false);
    if (!forbidden.ok) assert.equal(forbidden.error.code, "FORBIDDEN");

    const commands = fraudAdminCommands(depsFor(c, "admin"));
    assert.equal((await commands.addBlockedIp({ ip: "203.0.113.92" })).ok, true);

    const duplicate = await commands.addBlockedIp({ ip: "203.0.113.92" });
    assert.equal(duplicate.ok, false);
    if (!duplicate.ok) assert.equal(duplicate.error.code, "CATALOG_CONFLICT");

    const missing = await commands.removeBlockedIp({ ip: "203.0.113.99" });
    assert.equal(missing.ok, false);
    if (!missing.ok) assert.equal(missing.error.code, "FRAUD_LIST_ENTRY_NOT_FOUND");

    const invalid = await commands.addBlockedIp({ ip: "no-es-ip" });
    assert.equal(invalid.ok, false);
    if (!invalid.ok) assert.equal(invalid.error.code, "VALIDATION_FAILED");
  });
});

test("T6: cola de pedidos pagina con cursor server-side, sin duplicar ni filtrar DTO", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  await withTestTransaction(await testPool(), async (c) => {
    await seedAdmin(c);
    const orderIds: string[] = [];
    for (let i = 0; i < 3; i += 1) {
      const seeded = await seedPaidOrder(c, false);
      orderIds.push(seeded.orderId);
      await c.query(
        `INSERT INTO fraud_decisions (
           order_id, kind, outcome, score, signal_codes, amount_bob,
           currency, amount_original, fx_rate_to_bob, created_at
         ) VALUES (
           $1, 'assessment', 'retencion', 60,
           ARRAY['NEW_ACCOUNT_OR_EMAIL', 'HIGH_VALUE'], 100,
           'BOB', 100, 6.960000, $2::timestamptz
         )`,
        [seeded.orderId, `1900-01-01T00:0${i}:00.000Z`],
      );
    }

    const commands = fraudAdminCommands(depsFor(c, "customer"));
    const forbidden = await commands.listQueuePage({ limit: 2 });
    assert.equal(forbidden.ok, false);
    if (!forbidden.ok) assert.equal(forbidden.error.code, "FORBIDDEN");

    const admin = fraudAdminCommands(depsFor(c, "admin"));
    const page1 = await admin.listQueuePage({ limit: 2 });
    assert.equal(page1.ok, true, JSON.stringify(page1));
    if (!page1.ok) return;
    assert.deepEqual(
      page1.data.items.map((row) => row.orderId),
      [orderIds[0], orderIds[1]],
    );
    assert.ok(page1.data.nextCursor);
    assert.deepEqual(
      Object.keys(page1.data.items[0]).sort(),
      [
        "amountBob",
        "currency",
        "decidedAt",
        "kind",
        "orderId",
        "outcome",
        "publicCode",
        "score",
        "signalCodes",
        "total",
      ],
    );
    assert.ok(!("email" in page1.data.items[0]));

    const page2 = await admin.listQueuePage({
      limit: 2,
      cursor: page1.data.nextCursor,
    });
    assert.equal(page2.ok, true, JSON.stringify(page2));
    if (!page2.ok) return;
    assert.equal(page2.data.items[0]?.orderId, orderIds[2]);
    assert.ok(
      !page2.data.items.some(
        (row) => row.orderId === orderIds[0] || row.orderId === orderIds[1],
      ),
    );

    const invalidLimit = await admin.listQueuePage({ limit: 51 });
    assert.equal(invalidLimit.ok, false);
    if (!invalidLimit.ok) {
      assert.equal(invalidLimit.error.code, "VALIDATION_FAILED");
      assert.ok(invalidLimit.error.fields?.limit);
    }
    const invalidCursor = await admin.listQueuePage({ cursor: "bad-cursor" });
    assert.equal(invalidCursor.ok, false);
    if (!invalidCursor.ok) {
      assert.equal(invalidCursor.error.code, "VALIDATION_FAILED");
      assert.ok(invalidCursor.error.fields?.cursor);
    }
  });
});
