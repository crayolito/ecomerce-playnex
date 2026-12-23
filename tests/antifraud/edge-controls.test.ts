/**
 * Capa B (APPLY-B): controles de borde en registro/login/checkout, fail-closed,
 * privacidad de eventos, gate por IP y purga operativa.
 * Solo contra `playnex_test` local (:5433); sin BD se auto-gatea.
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
import { ACCESS_NOT_ALLOWED } from "../../src/lib/errors/codes.ts";
import { BusinessError } from "../../src/lib/errors/problem.ts";
import type { Queryable } from "../../src/features/product-detail/lib/price-fx.ts";
import {
  assertRegistrationAllowed,
  recordRegistrationFacts,
} from "../../src/features/antifraud/application/assert-registration-allowed.ts";
import { assertLoginAllowed } from "../../src/features/antifraud/application/assert-login-allowed.ts";
import { assertCheckoutAllowed } from "../../src/features/antifraud/application/assert-checkout-allowed.ts";
import { processOrderPaid } from "../../src/features/antifraud/application/process-order-paid.ts";
import { purgeOperationalData } from "../../src/features/antifraud/data/purge.ts";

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

const denied = (e: unknown) =>
  e instanceof BusinessError && e.code === ACCESS_NOT_ALLOWED;

type EdgeSettings = {
  blockIp?: boolean;
  blockDomain?: boolean;
  multiAccount?: boolean;
  fingerprint?: boolean;
  maxPerIp?: number;
  maxPerFingerprint?: number;
};

/** Engine prendido con banda de revisión alta: el score no aporta retención espuria. */
async function configureEdge(c: PoolClient, s: EdgeSettings = {}) {
  await c.query(
    `UPDATE fraud_settings
     SET enabled = true,
         high_value_threshold_bob = 500,
         manual_review_threshold_bob = 2000,
         high_value_threshold_usd = 72,
         manual_review_threshold_usd = 300,
         block_ip_enabled = $1,
         block_disposable_email_enabled = $2,
         multi_account_enabled = $3,
         fingerprint_enabled = $4,
         max_accounts_per_ip_24h = $5,
         max_accounts_per_fingerprint = $6
     WHERE id = true`,
    [
      s.blockIp ?? false,
      s.blockDomain ?? false,
      s.multiAccount ?? false,
      s.fingerprint ?? false,
      s.maxPerIp ?? 3,
      s.maxPerFingerprint ?? 1,
    ],
  );
}

async function seedUser(c: PoolClient, email = `u-${randomUUID()}@test.local`) {
  const out = await c.query<{ id: string }>(
    `INSERT INTO users (email, password_hash) VALUES ($1, 'x') RETURNING id`,
    [email],
  );
  return out.rows[0].id;
}

const HEADER = "fp-abc.123_XYZ:opaque";

test("AC-B1 registro con IP en lista → ACCESS_NOT_ALLOWED y evento sin PII", async (t) => {
  if (!isHappyPathAvailable()) return t.skip("playnex_test no disponible");
  await withTestTransaction(await testPool(), async (c) => {
    await configureEdge(c, { blockIp: true });
    await c.query(`INSERT INTO antifraud_blocked_ips (ip) VALUES ('203.0.113.50')`);

    await assert.rejects(
      () =>
        assertRegistrationAllowed(c, {
          email: "buyer@test.local",
          ip: "203.0.113.50",
        }),
      denied,
    );

    const ev = await c.query<{ signal_code: string; meta: Record<string, unknown> }>(
      `SELECT signal_code, meta FROM antifraud_events WHERE kind = 'edge_denied'`,
    );
    assert.equal(ev.rows.length, 1);
    assert.equal(ev.rows[0].signal_code, "IP_BLOCKED");
    assert.deepEqual(Object.keys(ev.rows[0].meta), ["surface"]);

    // IP fuera de lista: pasa.
    const ok = await assertRegistrationAllowed(c, {
      email: "buyer@test.local",
      ip: "198.51.100.7",
    });
    assert.equal(ok.fingerprintHash, null);
  });
});

test("AC-B1 login con IP en lista → bloqueo; sin lista → pasa", async (t) => {
  if (!isHappyPathAvailable()) return t.skip("playnex_test no disponible");
  await withTestTransaction(await testPool(), async (c) => {
    await configureEdge(c, { blockIp: true });
    await c.query(`INSERT INTO antifraud_blocked_ips (ip) VALUES ('203.0.113.51')`);

    await assert.rejects(
      () => assertLoginAllowed(c, { userId: null, ip: "203.0.113.51" }),
      denied,
    );
    await assertLoginAllowed(c, { userId: null, ip: "198.51.100.8" });
  });
});

test("AC-B2 dominio desechable: registro y checkout guest; toggle apagado no consulta", async (t) => {
  if (!isHappyPathAvailable()) return t.skip("playnex_test no disponible");
  await withTestTransaction(await testPool(), async (c) => {
    await configureEdge(c, { blockDomain: true });
    await c.query(`INSERT INTO antifraud_blocked_domains (domain) VALUES ('desechable.test')`);

    // citext: el email en mayúsculas también matchea.
    await assert.rejects(
      () =>
        assertRegistrationAllowed(c, {
          email: "User@DESECHABLE.TEST",
          ip: null,
        }),
      denied,
    );

    await assert.rejects(
      () =>
        assertCheckoutAllowed(c, {
          buyerType: "guest",
          email: "g@desechable.test",
          ip: null,
        }),
      denied,
    );

    // Cuenta: el checkout no revalida dominio.
    const account = await assertCheckoutAllowed(c, {
      buyerType: "customer",
      email: null,
      userId: randomUUID(),
      ip: null,
    });
    assert.equal(account.fingerprintHash, null);

    // Toggle apagado: la lista no se consulta.
    await c.query(`UPDATE fraud_settings SET block_disposable_email_enabled = false`);
    const ok = await assertRegistrationAllowed(c, {
      email: "user@desechable.test",
      ip: null,
    });
    assert.equal(ok.fingerprintHash, null);
  });
});

test("AC-B2 login NO revalida dominio ya aceptado", async (t) => {
  if (!isHappyPathAvailable()) return t.skip("playnex_test no disponible");
  await withTestTransaction(await testPool(), async (c) => {
    await configureEdge(c, { blockDomain: true });
    await c.query(`INSERT INTO antifraud_blocked_domains (domain) VALUES ('desechable.test')`);
    const userId = await seedUser(c, "ya-aceptado@desechable.test");

    // Login no recibe email: solo IP/fingerprint. No revalida el dominio.
    await assertLoginAllowed(c, { userId, ip: "198.51.100.9" });
  });
});

test("AC-B3 tope por IP se evalúa SOLO en registro", async (t) => {
  if (!isHappyPathAvailable()) return t.skip("playnex_test no disponible");
  await withTestTransaction(await testPool(), async (c) => {
    await configureEdge(c, { multiAccount: true, maxPerIp: 2 });
    const ip = "203.0.113.60";
    for (let i = 0; i < 2; i += 1) {
      const userId = await seedUser(c);
      await recordRegistrationFacts(c, { userId, ip, fingerprintHash: null });
    }

    await assert.rejects(
      () =>
        assertRegistrationAllowed(c, { email: "third@test.local", ip }),
      denied,
    );

    const ev = await c.query<{ signal_code: string }>(
      `SELECT signal_code FROM antifraud_events WHERE kind = 'edge_denied'`,
    );
    assert.equal(ev.rows[0]?.signal_code, "MULTI_ACCOUNT_IP");

    // Login y checkout no consultan el tope por IP.
    await assertLoginAllowed(c, { userId: null, ip });
    await assertCheckoutAllowed(c, {
      buyerType: "guest",
      email: "third@test.local",
      ip,
    });
  });
});

test("AC-B4 tope fingerprint: registro, login y checkout guest; cuenta no bloquea", async (t) => {
  if (!isHappyPathAvailable()) return t.skip("playnex_test no disponible");
  await withTestTransaction(await testPool(), async (c) => {
    await configureEdge(c, { fingerprint: true, maxPerFingerprint: 1 });
    const owner = await seedUser(c);
    const registered = await assertRegistrationAllowed(c, {
      email: "owner@test.local",
      ip: null,
      fingerprintHeader: HEADER,
    });
    assert.ok(registered.fingerprintHash);
    await recordRegistrationFacts(c, {
      userId: owner,
      ip: null,
      fingerprintHash: registered.fingerprintHash,
    });

    // Registro: segunda cuenta con el mismo dispositivo → tope.
    await assert.rejects(
      () =>
        assertRegistrationAllowed(c, {
          email: "second@test.local",
          ip: null,
          fingerprintHeader: HEADER,
        }),
      denied,
    );

    // Login: cuenta nueva sin ese fingerprint + dispositivo sobre el tope → bloqueo.
    const stranger = await seedUser(c);
    await assert.rejects(
      () =>
        assertLoginAllowed(c, {
          userId: stranger,
          ip: null,
          fingerprintHeader: HEADER,
        }),
      denied,
    );

    // Login del dueño: ya vinculado, no re-cuenta contra el tope.
    await assertLoginAllowed(c, {
      userId: owner,
      ip: null,
      fingerprintHeader: HEADER,
    });

    // Checkout guest: sobre el tope → bloqueo; cuenta → permitido.
    await assert.rejects(
      () =>
        assertCheckoutAllowed(c, {
          buyerType: "guest",
          email: "g@test.local",
          ip: null,
          fingerprintHeader: HEADER,
        }),
      denied,
    );
    const account = await assertCheckoutAllowed(c, {
      buyerType: "customer",
      email: null,
      userId: owner,
      ip: null,
      fingerprintHeader: HEADER,
    });
    assert.ok(account.fingerprintHash);
  });
});

test("AC-B5 fingerprint: toggle on exige header; off lo hace opcional", async (t) => {
  if (!isHappyPathAvailable()) return t.skip("playnex_test no disponible");
  await withTestTransaction(await testPool(), async (c) => {
    await configureEdge(c, { fingerprint: true });
    await assert.rejects(
      () => assertRegistrationAllowed(c, { email: "a@test.local", ip: null }),
      denied,
    );
    await assert.rejects(
      () =>
        assertCheckoutAllowed(c, {
          buyerType: "guest",
          email: "a@test.local",
          ip: null,
        }),
      denied,
    );

    await c.query(`UPDATE fraud_settings SET fingerprint_enabled = false`);
    const reg = await assertRegistrationAllowed(c, {
      email: "a@test.local",
      ip: null,
    });
    assert.equal(reg.fingerprintHash, null);
    const checkout = await assertCheckoutAllowed(c, {
      buyerType: "guest",
      email: "a@test.local",
      ip: null,
    });
    assert.equal(checkout.fingerprintHash, null);
  });
});

test("AC-B6 fail-closed: fallo de lectura de settings → ACCESS_NOT_ALLOWED + evento", async (t) => {
  if (!isHappyPathAvailable()) return t.skip("playnex_test no disponible");
  await withTestTransaction(await testPool(), async (c) => {
    await configureEdge(c);
    const failing = {
      query: (text: string, params?: unknown[]) => {
        if (/FROM\s+fraud_settings/.test(text)) {
          return Promise.reject(new Error("statement timeout"));
        }
        return c.query(text, params);
      },
    } as unknown as Queryable;

    await assert.rejects(
      () =>
        assertRegistrationAllowed(failing, {
          email: "a@test.local",
          ip: null,
        }),
      denied,
    );

    const ev = await c.query<{ signal_code: string }>(
      `SELECT signal_code FROM antifraud_events WHERE kind = 'edge_denied'`,
    );
    assert.equal(ev.rows[0]?.signal_code, "EDGE_IO_FAILED");
  });
});

test("AC-B6 fail-closed: DB caída al auditar también rechaza", async (t) => {
  if (!isHappyPathAvailable()) return t.skip("playnex_test no disponible");
  const broken = {
    query: () => Promise.reject(new Error("connection reset")),
  } as unknown as Queryable;
  await assert.rejects(
    () => assertLoginAllowed(broken, { userId: null, ip: "203.0.113.1" }),
    denied,
  );
});

test("AC-B7 gate: orders.created_ip en lista fuerza retención", async (t) => {
  if (!isHappyPathAvailable()) return t.skip("playnex_test no disponible");
  await withTestTransaction(await testPool(), async (c) => {
    await configureEdge(c, { blockIp: false });
    await c.query(`INSERT INTO antifraud_blocked_ips (ip) VALUES ('203.0.113.70')`);

    const order = await c.query<{ id: string }>(
      `INSERT INTO orders (
         guest_email, buyer_type, status, currency, subtotal, discount_total,
         total, price_audience, fx_rate_to_bob, created_ip, paid_at
       ) VALUES ($1, 'guest', 'paid', 'BOB', 100, 0, 100, 'client', 6.96, '203.0.113.70', now())
       RETURNING id`,
      [`gate-${randomUUID()}@test.local`],
    );
    const out = await processOrderPaid(c, {
      orderId: order.rows[0].id,
      paymentId: null,
    });
    assert.equal(out.status, "assessed");
    if (out.status !== "assessed") return;
    assert.equal(out.outcome, "retencion");
    assert.equal(out.released, false);

    const decision = await c.query<{ signal_codes: string[] }>(
      `SELECT signal_codes FROM fraud_decisions WHERE order_id = $1`,
      [order.rows[0].id],
    );
    assert.ok(decision.rows[0]?.signal_codes.includes("IP_BLOCKED"));
  });
});

test("AC-B7 gate: dominio del correo listado fuerza retención", async (t) => {
  if (!isHappyPathAvailable()) return t.skip("playnex_test no disponible");
  await withTestTransaction(await testPool(), async (c) => {
    await configureEdge(c);
    await c.query(`INSERT INTO antifraud_blocked_domains (domain) VALUES ('gate-desechable.test')`);

    const order = await c.query<{ id: string }>(
      `INSERT INTO orders (
         guest_email, buyer_type, status, currency, subtotal, discount_total,
         total, price_audience, fx_rate_to_bob, paid_at
       ) VALUES ($1, 'guest', 'paid', 'BOB', 100, 0, 100, 'client', 6.96, now())
       RETURNING id`,
      [`gate-${randomUUID()}@gate-desechable.test`],
    );
    const out = await processOrderPaid(c, {
      orderId: order.rows[0].id,
      paymentId: null,
    });
    assert.equal(out.status, "assessed");
    if (out.status !== "assessed") return;
    assert.equal(out.outcome, "retencion");
  });
});

test("AC-P3 purga B: observaciones vencidas, fingerprints de soft-deleted y contexto terminal", async (t) => {
  if (!isHappyPathAvailable()) return t.skip("playnex_test no disponible");
  await withTestTransaction(await testPool(), async (c) => {
    const alive = await seedUser(c);
    const deleted = await seedUser(c);
    await c.query(`UPDATE users SET deleted_at = now() WHERE id = $1`, [deleted]);

    await c.query(
      `INSERT INTO registration_ip_observations (user_id, ip, created_at)
       VALUES ($1, '203.0.113.80', now() - interval '30 days'),
              ($1, '203.0.113.81', now())`,
      [alive],
    );
    await c.query(
      `INSERT INTO user_device_fingerprints (user_id, fingerprint_hash)
       VALUES ($1, $2), ($3, $4)`,
      [alive, "b".repeat(64), deleted, "c".repeat(64)],
    );

    const expired = await c.query<{ id: string }>(
      `INSERT INTO orders (
         guest_email, buyer_type, status, currency, subtotal, discount_total,
         total, price_audience, fx_rate_to_bob
       ) VALUES ('purge@test.local', 'guest', 'expired', 'BOB', 1, 0, 1, 'client', 6.96)
       RETURNING id`,
    );
    await c.query(
      `INSERT INTO checkout_device_context (order_id, fingerprint_hash) VALUES ($1, $2)`,
      [expired.rows[0].id, "d".repeat(64)],
    );

    const purged = await purgeOperationalData(c, { retentionDays: 7, batch: 50 });
    assert.equal(purged.registrationIpObservations, 1);
    assert.equal(purged.deviceFingerprints, 1);
    assert.equal(purged.checkoutDeviceContext, 1);

    const obs = await c.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM registration_ip_observations`,
    );
    assert.equal(obs.rows[0].n, 1);
  });
});
