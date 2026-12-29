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
import {
  ORDER_ACCESS_DENIED,
  ORDER_NOT_FOUND,
} from "../../src/lib/errors/codes.ts";
import { BusinessError } from "../../src/lib/errors/problem.ts";
import {
  createOrder,
  type CreateOrderDeps,
} from "../../src/features/checkout/lib/create-order.ts";
import { loadOrderCurrencyRail } from "../../src/features/checkout/lib/order-currency-rail.ts";
import {
  claimOrderIssue,
  getOrderByAccessToken,
  issueEmailDeliveryToken,
  linkGuestOrderToUser,
  recoverOrdersByGuestEmail,
} from "../../src/features/checkout/lib/order-access.ts";
import { getOrderDeliveryView } from "../../src/features/entrega/application/get-order-delivery-view.ts";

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

function savepointPool(c: PoolClient): CreateOrderDeps["pool"] {
  const wrapper = {
    query: (text: string, params?: unknown[]) => {
      if (text === "BEGIN") return c.query("SAVEPOINT checkout_access");
      if (text === "COMMIT") return c.query("RELEASE SAVEPOINT checkout_access");
      if (text === "ROLLBACK") return c.query("ROLLBACK TO SAVEPOINT checkout_access");
      return c.query(text, params);
    },
    release: () => {},
  };
  return {
    connect: async () => wrapper as unknown as PoolClient,
    query: (text: string, params?: unknown[]) => c.query(text, params),
  } as CreateOrderDeps["pool"];
}

async function seed(c: PoolClient): Promise<string> {
  await c.query(
    `INSERT INTO exchange_rates (base_currency, quote_currency, rate, note)
     VALUES ('USD','BOB',6.96,'access-test')`,
  );
  await c.query(`UPDATE payment_methods SET is_enabled = false`);
  await c.query(`UPDATE payment_methods SET is_enabled = true WHERE code = 'binance_pay'`);
  const slug = `acc-${randomUUID().slice(0, 8)}`;
  const p = await c.query<{ id: string }>(
    `INSERT INTO products (title, slug, status) VALUES ($1,$2,'active') RETURNING id`,
    [`T-${slug}`, slug],
  );
  const v = await c.query<{ id: string }>(
    `INSERT INTO product_variants (
       product_id, name, fulfillment_type, price_mode, list_price, is_enabled,
       price_client_usd_mode, price_client_usd_amount,
       price_reseller_usd_mode, price_reseller_usd_amount, price_base_usd) VALUES ($1,'v','manual_chat','fixed',10,true,'manual',10,'manual',10, 10)
     RETURNING id`,
    [p.rows[0].id],
  );
  return v.rows[0].id;
}

test("token pedido A no abre pedido B (ORDER_NOT_FOUND, sin filtrar existencia)", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  await withTestTransaction(await testPool(), async (c) => {
    const variantId = await seed(c);
    const deps = {
      pool: savepointPool(c),
      startPayment: {
        async start() {
          return { ok: true as const, providerRef: null };
        },
      },
      captcha: { async verify() {} },
      currencyRail: { load: loadOrderCurrencyRail },
    };
    const orderA = await createOrder(
      {
        lines: [{ variantId, quantity: 1 }],
        currency: "USD",
        methodCode: "binance_pay",
        guestEmail: "order-a@test.local",
        idempotencyKey: `acc-a-${randomUUID()}`,
        session: null,
        correlationId: randomUUID(),
      },
      deps,
    );
    const orderB = await createOrder(
      {
        lines: [{ variantId, quantity: 1 }],
        currency: "USD",
        methodCode: "binance_pay",
        guestEmail: "order-b@test.local",
        idempotencyKey: `acc-b-${randomUUID()}`,
        session: null,
        correlationId: randomUUID(),
      },
      deps,
    );

    const viewA = await getOrderByAccessToken(c, orderA.accessToken);
    assert.equal(viewA.orderId, orderA.orderId);
    assert.notEqual(viewA.orderId, orderB.orderId);

    const viewB = await getOrderByAccessToken(c, orderB.accessToken);
    assert.equal(viewB.orderId, orderB.orderId);

    // Token A nunca revela/abre B; código idéntico a token inexistente.
    await assert.rejects(
      () => getOrderByAccessToken(c, orderA.accessToken + "x"),
      (e: unknown) => e instanceof BusinessError && e.code === ORDER_NOT_FOUND,
    );
    await assert.rejects(
      () =>
        claimOrderIssue({
          db: c,
          orderId: orderB.orderId,
          session: null,
          guestEmail: "order-a@test.local",
        }),
      (e: unknown) => e instanceof BusinessError && e.code === ORDER_NOT_FOUND,
    );
    await assert.rejects(
      () =>
        claimOrderIssue({
          db: c,
          orderId: randomUUID(),
          session: null,
          guestEmail: "order-a@test.local",
        }),
      (e: unknown) => e instanceof BusinessError && e.code === ORDER_NOT_FOUND,
    );
  });
});

test("get-by-token + recover + claim + link EMAIL_NOT_VERIFIED", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  await withTestTransaction(await testPool(), async (c) => {
    const variantId = await seed(c);
    const created = await createOrder(
      {
        lines: [{ variantId, quantity: 1 }],
        currency: "USD",
        methodCode: "binance_pay",
        guestEmail: "access@test.local",
        idempotencyKey: `acc-${randomUUID()}`,
        session: null,
        correlationId: randomUUID(),
      },
      {
        pool: savepointPool(c),
        startPayment: { async start() { return { ok: true, providerRef: null }; } },
        captcha: { async verify() {} },
        currencyRail: { load: loadOrderCurrencyRail },
      },
    );

    const view = await getOrderByAccessToken(c, created.accessToken);
    assert.equal(view.orderId, created.orderId);
    assert.equal(view.publicCode, created.publicCode);

    await assert.rejects(
      () => getOrderByAccessToken(c, "not-a-real-token"),
      (e: unknown) => e instanceof BusinessError && e.code === ORDER_NOT_FOUND,
    );

    const recovered = await recoverOrdersByGuestEmail(c, "access@test.local");
    assert.ok(recovered.some((r) => r.publicCode === created.publicCode));
    const empty = await recoverOrdersByGuestEmail(c, "nobody@test.local");
    assert.equal(empty.length, 0);

    const claim1 = await claimOrderIssue({
      db: c,
      orderId: created.orderId,
      session: null,
      guestEmail: "access@test.local",
    });
    const claim2 = await claimOrderIssue({
      db: c,
      orderId: created.orderId,
      session: null,
      guestEmail: "access@test.local",
    });
    assert.equal(claim1.conversationId, claim2.conversationId);

    const user = await c.query<{ id: string }>(
      `INSERT INTO users (email, password_hash, role) VALUES ($1,'x','customer') RETURNING id`,
      [`u-${randomUUID()}@test.local`],
    );
    await linkGuestOrderToUser({
      db: c,
      orderId: created.orderId,
      session: { userId: user.rows[0].id, role: "customer" },
    });
    const linked = await c.query<{ user_id: string | null; buyer_type: string }>(
      `SELECT user_id, buyer_type FROM orders WHERE id = $1`,
      [created.orderId],
    );
    assert.equal(linked.rows[0].user_id, user.rows[0].id);
    assert.equal(linked.rows[0].buyer_type, "customer");
  });
});

test("token de correo del invitado abre el pedido y la vista de entrega", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  await withTestTransaction(await testPool(), async (c) => {
    const variantId = await seed(c);
    const created = await createOrder(
      {
        lines: [{ variantId, quantity: 1 }],
        currency: "USD",
        methodCode: "binance_pay",
        guestEmail: "email-token@test.local",
        idempotencyKey: `acc-mail-${randomUUID()}`,
        session: null,
        correlationId: randomUUID(),
      },
      {
        pool: savepointPool(c),
        startPayment: { async start() { return { ok: true as const, providerRef: null }; } },
        captcha: { async verify() {} },
        currencyRail: { load: loadOrderCurrencyRail },
      },
    );
    // El enlace del correo es la ÚNICA credencial: sin token del checkout.
    await c.query(`UPDATE orders SET access_token_hash = NULL WHERE id = $1`, [
      created.orderId,
    ]);

    const issued = await issueEmailDeliveryToken(c, {
      orderId: created.orderId,
    });

    const view = await getOrderByAccessToken(c, issued.plaintext);
    assert.equal(view.orderId, created.orderId);
    assert.equal(view.publicCode, created.publicCode);

    const delivery = await getOrderDeliveryView({ token: issued.plaintext }, c);
    assert.equal(delivery.publicCode, created.publicCode);

    // Vencido (emitido hace 61 días): mismo 404 uniforme, sin filtrar existencia.
    const stale = await issueEmailDeliveryToken(c, {
      orderId: created.orderId,
      now: new Date(Date.now() - 61 * 24 * 60 * 60 * 1_000),
    });
    await assert.rejects(
      () => getOrderByAccessToken(c, stale.plaintext),
      (e: unknown) => e instanceof BusinessError && e.code === ORDER_NOT_FOUND,
    );
    await assert.rejects(
      () => getOrderDeliveryView({ token: stale.plaintext }, c),
      (e: unknown) => e instanceof BusinessError && e.code === ORDER_ACCESS_DENIED,
    );
  });
});
