/**
 * U1 — create dinero nivel 3 (FX, moneda, stock, idempotencia, StartPayment fail-closed).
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
  CURRENCY_METHOD_MISMATCH,
  ERROR_HTTP_STATUS,
  FX_RATE_MISSING,
  IDEMPOTENCY_CONFLICT,
  INPUT_DATA_INVALID,
  INSUFFICIENT_STOCK,
  START_PAYMENT_FAILED,
  VALIDATION_FAILED,
  VARIANT_UNAVAILABLE,
  WALLET_NOT_FOR_GUEST,
} from "../../src/lib/errors/codes.ts";
import {
  BusinessError,
  toProblemResponse,
} from "../../src/lib/errors/problem.ts";
import {
  createOrder,
  type CreateOrderDeps,
} from "../../src/features/checkout/lib/create-order.ts";
import { assertPaymentMethodAllowed } from "../../src/features/checkout/lib/method-matrix.ts";
import { loadOrderCurrencyRail } from "../../src/features/checkout/lib/order-currency-rail.ts";
import { expireOrder } from "../../src/features/checkout/lib/expire-order.ts";
import { createProduct, listVariants, updateVariant } from "../../src/features/admin/data/catalog-admin-ops.ts";
import { productCreateSchema } from "../../src/features/admin/data/catalog-schemas.ts";
import type { StartPaymentPort } from "../../src/features/checkout/lib/ports.ts";
import { failClosedStartPayment } from "../../src/features/checkout/lib/start-payment-fail-closed.ts";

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

function savepointPool(c: PoolClient): CreateOrderDeps["pool"] {
  const wrapper = {
    query: (text: string, params?: unknown[]) => {
      if (text === "BEGIN") return c.query("SAVEPOINT checkout_create");
      if (text === "COMMIT") return c.query("RELEASE SAVEPOINT checkout_create");
      if (text === "ROLLBACK") return c.query("ROLLBACK TO SAVEPOINT checkout_create");
      return c.query(text, params);
    },
    release: () => {},
  };
  return {
    connect: async () => wrapper as unknown as PoolClient,
    query: (text: string, params?: unknown[]) => c.query(text, params),
  } as CreateOrderDeps["pool"];
}

async function seedRate(c: PoolClient, rate = "6.960000"): Promise<void> {
  await c.query(
    `INSERT INTO exchange_rates (base_currency, quote_currency, rate, note)
     VALUES ('USD', 'BOB', $1::numeric, 'checkout-test')`,
    [rate],
  );
}

/** AC-MR-22: habilita el riel USD (BD de test nace con is_enabled=false). */
async function seedRails(c: PoolClient): Promise<void> {
  await c.query(`UPDATE payment_methods SET is_enabled = false`);
  await c.query(`UPDATE payment_methods SET is_enabled = true WHERE code = 'binance_pay'`);
}

async function seedProduct(
  c: PoolClient,
  opts?: {
    fulfillment?: string;
    listPrice?: string;
    manualFulfillmentType?: string | null;
    inputSchema?: unknown;
    variantInputSchema?: unknown;
    stockQuantity?: number | null;
  },
): Promise<{ productId: string; variantId: string }> {
  const slug = `chk-${randomUUID().slice(0, 8)}`;
  const product = await c.query<{ id: string }>(
    `INSERT INTO products (title, slug, status, description, manual_fulfillment_type, input_schema)
     VALUES ($1, $2, 'active', 't', $3, $4::jsonb) RETURNING id`,
    [
      `P-${slug}`,
      slug,
      opts?.manualFulfillmentType ?? null,
      JSON.stringify(opts?.inputSchema ?? []),
    ],
  );
  const productId = product.rows[0].id;
  const fulfillment = opts?.fulfillment ?? "own_stock";
  const listPrice = opts?.listPrice ?? "10.00";
  const variant = await c.query<{ id: string }>(
    `INSERT INTO product_variants (
       product_id, name, fulfillment_type, price_mode, list_price, is_enabled, input_schema,
       price_client_usd_mode, price_client_usd_amount,
       price_reseller_usd_mode, price_reseller_usd_amount, price_base_usd) VALUES (
       $1, 'v1', $2, 'fixed', $3::numeric, true, $4::jsonb,
       'manual', $3::numeric, 'manual', $3::numeric, $3::numeric) RETURNING id`,
    [
      productId,
      fulfillment,
      listPrice,
      JSON.stringify(opts?.variantInputSchema ?? []),
    ],
  );
  const variantId = variant.rows[0].id;
  if (opts?.stockQuantity !== undefined && opts.stockQuantity !== null) {
    await c.query(
      `UPDATE product_variants SET stock_quantity = $2 WHERE id = $1`,
      [variantId, opts.stockQuantity],
    );
  }
  return { productId, variantId };
}

async function seedStock(c: PoolClient, variantId: string, n: number): Promise<void> {
  for (let i = 0; i < n; i++) {
    const payload = Buffer.from(`u-${i}-${randomUUID()}`);
    const hash = createHash("sha256").update(payload).digest();
    await c.query(
      `INSERT INTO stock_units (variant_id, payload_enc, content_hash, status)
       VALUES ($1, $2, $3, 'available')`,
      [variantId, payload, hash],
    );
  }
}

const okStartPayment: StartPaymentPort = {
  async start(cmd) {
    return { ok: true, providerRef: `ref-${cmd.orderId.slice(0, 8)}` };
  },
};

test("matriz métodos: mismatch y wallet guest", () => {
  assert.throws(
    () =>
      assertPaymentMethodAllowed({
        currency: "BOB",
        methodCode: "binance_pay",
        isGuest: false,
      }),
    (e: unknown) => e instanceof BusinessError && e.code === CURRENCY_METHOD_MISMATCH,
  );
  assert.throws(
    () =>
      assertPaymentMethodAllowed({
        currency: "BOB",
        methodCode: "wallet",
        isGuest: true,
      }),
    (e: unknown) => e instanceof BusinessError && e.code === WALLET_NOT_FOR_GUEST,
  );
  // T4: USD + wallet permitido para usuario logueado; invitado sigue rechazado.
  assert.doesNotThrow(() =>
    assertPaymentMethodAllowed({
      currency: "USD",
      methodCode: "wallet",
      isGuest: false,
    }),
  );
  assert.throws(
    () =>
      assertPaymentMethodAllowed({
        currency: "USD",
        methodCode: "wallet",
        isGuest: true,
      }),
    (e: unknown) => e instanceof BusinessError && e.code === WALLET_NOT_FOR_GUEST,
  );
  assert.equal(ERROR_HTTP_STATUS[START_PAYMENT_FAILED], 502);
  assert.equal(ERROR_HTTP_STATUS[INSUFFICIENT_STOCK], 409);
});

test("manual_topup: checkout exige requeridos y claves sin validar formato (email/número)", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  await withTestTransaction(await testPool(), async (c) => {
    await seedRate(c);
    await seedRails(c);
    const inputSchema = [
      { key: "player_id", label: "ID de jugador", required: true, type: "text" },
      { key: "amount", label: "Monto", required: true, type: "number" },
      { key: "contact_email", label: "Correo", required: false, type: "email" },
      { key: "note", label: "Nota", required: false, type: "text" },
    ];
    const { variantId } = await seedProduct(c, {
      fulfillment: "manual_chat",
      manualFulfillmentType: "manual_topup",
      inputSchema,
    });
    const deps = {
      pool: savepointPool(c),
      startPayment: okStartPayment,
      captcha: { async verify() {} },
      currencyRail: { load: loadOrderCurrencyRail },
    };
    const makeOrder = (inputData: Record<string, unknown>, suffix: string) =>
      createOrder(
        {
          lines: [{ variantId, quantity: 1, inputData }],
          currency: "USD",
          methodCode: "binance_pay",
          guestEmail: "topup@test.local",
          idempotencyKey: `topup-${suffix}-${randomUUID()}`,
          session: null,
          correlationId: randomUUID(),
        },
        deps,
      );

    const before = await c.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM orders`,
    );
    await c.query(
      `UPDATE products SET input_schema = $2::jsonb WHERE id = (
         SELECT product_id FROM product_variants WHERE id = $1)`,
      [variantId, JSON.stringify([{ key: "Bad Key", label: "ID", required: true, type: "text" }])],
    );
    await assert.rejects(
      () => makeOrder({ player_id: "player-1", amount: "12.5" }, "invalid-schema"),
      (error: unknown) =>
        error instanceof BusinessError && error.code === INPUT_DATA_INVALID,
    );
    await c.query(
      `UPDATE products SET input_schema = $2::jsonb WHERE id = (
         SELECT product_id FROM product_variants WHERE id = $1)`,
      [variantId, JSON.stringify(inputSchema)],
    );
    for (const invalidData of [
      { player_id: "player-1" },
      { player_id: "player-1", amount: "12.5", unexpected: "extra" },
      { player_id: "player-1", amount: 12.5 },
      { player_id: "   ", amount: "12.5" },
    ]) {
      await assert.rejects(
        () => makeOrder(invalidData, "invalid"),
        (error: unknown) =>
          error instanceof BusinessError && error.code === INPUT_DATA_INVALID,
      );
    }
    let validationError: BusinessError | undefined;
    await assert.rejects(
      () =>
        makeOrder(
          {
            player_id: "   ",
            contact_email: "not-an-email",
            unexpected: "must-not-be-echoed",
          },
          "multiple-invalid-fields",
        ),
      (error: unknown) => {
        if (!(error instanceof BusinessError)) return false;
        validationError = error;
        return error.code === INPUT_DATA_INVALID;
      },
    );
    assert.ok(validationError);
    const expectedFieldErrors = {
      player_id: [INPUT_DATA_INVALID],
      amount: [INPUT_DATA_INVALID],
      unexpected: [INPUT_DATA_INVALID],
    };
    assert.deepEqual(validationError.fields, expectedFieldErrors);
    const validationResponse = toProblemResponse(validationError);
    assert.equal(validationResponse.status, 422);
    assert.equal(
      validationResponse.headers.get("content-type"),
      "application/problem+json",
    );
    const validationProblem = await validationResponse.json();
    assert.deepEqual(
      validationProblem.errors,
      Object.keys(expectedFieldErrors).map((field) => ({
        field,
        code: INPUT_DATA_INVALID,
      })),
    );
    assert.equal(
      JSON.stringify(validationProblem).includes("must-not-be-echoed"),
      false,
    );
    const afterInvalid = await c.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM orders`,
    );
    assert.equal(afterInvalid.rows[0].n, before.rows[0].n);

    const result = await makeOrder(
      {
        player_id: " player-1 ",
        amount: " doce ",
        contact_email: " correo-no-valido ",
        note: "   ",
      },
      "valid",
    );
    const item = await c.query<{ input_data: Record<string, string> }>(
      `SELECT input_data FROM order_items WHERE order_id = $1`,
      [result.orderId],
    );
    const afterFirst = await c.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM orders`,
    );
    const secondResult = await makeOrder(
      { player_id: "player-2", amount: "20", contact_email: "otro-correo-invalido" },
      "valid-second",
    );
    const secondItem = await c.query<{ input_data: Record<string, string> }>(
      `SELECT input_data FROM order_items WHERE order_id = $1`,
      [secondResult.orderId],
    );
    const afterSecond = await c.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM orders`,
    );
    const stockQuantity = await c.query<{ stock_quantity: number | null }>(
      `SELECT stock_quantity FROM product_variants WHERE id = $1`,
      [variantId],
    );

    assert.deepEqual(item.rows[0].input_data, {
      player_id: "player-1",
      amount: "doce",
      contact_email: "correo-no-valido",
    });
    assert.deepEqual(secondItem.rows[0].input_data, {
      player_id: "player-2",
      amount: "20",
      contact_email: "otro-correo-invalido",
    });
    assert.equal(result.status, "pending_payment");
    assert.equal(before.rows[0].n + 1, afterFirst.rows[0].n);
    assert.equal(secondResult.status, "pending_payment");
    assert.equal(before.rows[0].n + 2, afterSecond.rows[0].n);
    assert.equal(stockQuantity.rows[0].stock_quantity, null);
    assert.equal(
      (await c.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM stock_units WHERE variant_id = $1`,
        [variantId],
      )).rows[0].n,
      0,
    );
  });
});

test("variante manual (account_pool): exige requeridos sin validar formato de email antes de crear el pedido", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  await withTestTransaction(await testPool(), async (c) => {
    await seedRate(c);
    await seedRails(c);
    const inputSchema = [
      { key: "player_id", label: "ID de jugador", required: true, type: "text" },
      { key: "contact_email", label: "Correo", required: false, type: "email" },
    ];
    const { variantId } = await seedProduct(c, {
      fulfillment: "manual_chat",
      manualFulfillmentType: "account_pool",
      inputSchema,
    });
    const deps = {
      pool: savepointPool(c),
      startPayment: okStartPayment,
      captcha: { async verify() {} },
      currencyRail: { load: loadOrderCurrencyRail },
    };
    const guestEmail = `manual-${randomUUID()}@test.local`;
    let validationError: BusinessError | undefined;
    await assert.rejects(
      () =>
        createOrder(
          {
            lines: [{ variantId, quantity: 1, inputData: { contact_email: "correo-no-valido" } }],
            currency: "USD",
            methodCode: "binance_pay",
            guestEmail,
            idempotencyKey: `manual-invalid-${randomUUID()}`,
            session: null,
            correlationId: randomUUID(),
          },
          deps,
        ),
      (error: unknown) => {
        if (!(error instanceof BusinessError)) return false;
        validationError = error;
        return error.code === INPUT_DATA_INVALID;
      },
    );
    assert.ok(validationError);
    assert.deepEqual(validationError.fields, {
      player_id: [INPUT_DATA_INVALID],
    });
    const before = await c.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM orders WHERE guest_email = $1`,
      [guestEmail],
    );
    assert.equal(before.rows[0].n, 0);

    const result = await createOrder(
      {
        lines: [
          {
            variantId,
            quantity: 1,
            inputData: { player_id: " 123 ", contact_email: "correo-no-valido" },
          },
        ],
        currency: "USD",
        methodCode: "binance_pay",
        guestEmail,
        idempotencyKey: `manual-valid-${randomUUID()}`,
        session: null,
        correlationId: randomUUID(),
      },
      deps,
    );
    const item = await c.query<{ input_data: Record<string, string> }>(
      `SELECT input_data FROM order_items WHERE order_id = $1`,
      [result.orderId],
    );
    assert.deepEqual(item.rows[0].input_data, {
      player_id: "123",
      contact_email: "correo-no-valido",
    });
  });
});

test("account_pool/code_pool: products.input_schema=[] no pide campos aunque la variante tenga schema legado", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  await withTestTransaction(await testPool(), async (c) => {
    await seedRate(c);
    await seedRails(c);
    const deps = {
      pool: savepointPool(c),
      startPayment: okStartPayment,
      captcha: { async verify() {} },
      currencyRail: { load: loadOrderCurrencyRail },
    };
    for (const manualFulfillmentType of ["account_pool", "code_pool"] as const) {
      const { variantId } = await seedProduct(c, {
        fulfillment: "manual_chat",
        manualFulfillmentType,
        inputSchema: [],
        variantInputSchema: [
          { key: "legacy_uid", label: "UID legado", required: true, type: "text" },
        ],
        stockQuantity: 1,
      });
      const result = await createOrder(
        {
          lines: [{ variantId, quantity: 1 }],
          currency: "USD",
          methodCode: "binance_pay",
          guestEmail: `legacy-${manualFulfillmentType}-${randomUUID()}@test.local`,
          idempotencyKey: `legacy-${manualFulfillmentType}-${randomUUID()}`,
          session: null,
          correlationId: randomUUID(),
        },
        deps,
      );
      assert.equal(result.status, "pending_payment");
      const item = await c.query<{ input_data: Record<string, unknown> }>(
        `SELECT input_data FROM order_items WHERE order_id = $1`,
        [result.orderId],
      );
      assert.deepEqual(item.rows[0].input_data, {}, manualFulfillmentType);
      const stock = await c.query<{ stock_quantity: number | null }>(
        `SELECT stock_quantity FROM product_variants WHERE id = $1`,
        [variantId],
      );
      assert.equal(stock.rows[0]?.stock_quantity, 0, manualFulfillmentType);

      await assert.rejects(
        () =>
          createOrder(
            {
              lines: [{ variantId, quantity: 1 }],
              currency: "USD",
              methodCode: "binance_pay",
              guestEmail: `legacy-out-${manualFulfillmentType}-${randomUUID()}@test.local`,
              idempotencyKey: `legacy-out-${manualFulfillmentType}-${randomUUID()}`,
              session: null,
              correlationId: randomUUID(),
            },
            deps,
          ),
        (error: unknown) =>
          error instanceof BusinessError && error.code === VARIANT_UNAVAILABLE,
      );
    }
  });
});

test("FX_RATE_MISSING pre-TX: cero escrituras orders/items/stock", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  await withTestTransaction(await testPool(), async (c) => {
    await seedRails(c);
    const { variantId } = await seedProduct(c, { fulfillment: "manual_chat" });
    // Costo legado en BOB: la base USD exige la tasa para convertir el costo.
    await c.query(
      `UPDATE product_variants SET cost_amount = 50.0000, cost_currency = 'BOB' WHERE id = $1`,
      [variantId],
    );
    const beforeOrders = await c.query(`SELECT count(*)::int AS n FROM orders`);
    const base = savepointPool(c);
    const noFxPool = {
      connect: () => base.connect(),
      query: async (text: string, params?: unknown[]) => {
        if (/FROM\s+exchange_rates/i.test(text)) {
          return { rows: [], rowCount: 0 };
        }
        return base.query(text, params);
      },
    } as CreateOrderDeps["pool"];
    await assert.rejects(
      () =>
        createOrder(
          {
            lines: [{ variantId, quantity: 1 }],
            currency: "USD",
            methodCode: "binance_pay",
            guestEmail: "g@test.local",
            idempotencyKey: `fx-${randomUUID()}`,
            session: null,
            correlationId: randomUUID(),
            captchaToken: "skip",
          },
          {
            pool: noFxPool,
            startPayment: okStartPayment,
            captcha: { async verify() {} },
            currencyRail: { load: loadOrderCurrencyRail },
          },
        ),
      (e: unknown) => e instanceof BusinessError && e.code === FX_RATE_MISSING,
    );
    const afterOrders = await c.query(`SELECT count(*)::int AS n FROM orders`);
    assert.equal(afterOrders.rows[0].n, beforeOrders.rows[0].n);
    const items = await c.query(
      `SELECT count(*)::int AS n FROM order_items WHERE variant_id = $1`,
      [variantId],
    );
    assert.equal(items.rows[0].n, 0);
  });
});

test("create USD: freeze fx_rate_to_bob + snapshots + StartPayment fail-closed no borra", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  await withTestTransaction(await testPool(), async (c) => {
    await seedRate(c);
    await seedRails(c);
    const { variantId } = await seedProduct(c, { fulfillment: "own_stock", listPrice: "25.50" });
    await seedStock(c, variantId, 2);

    const result = await createOrder(
      {
        lines: [{ variantId, quantity: 1 }],
        currency: "USD",
        methodCode: "binance_pay",
        guestEmail: "buyer@test.local",
        idempotencyKey: `bob-${randomUUID()}`,
        session: null,
        correlationId: randomUUID(),
        clientQuotedTotal: "1.00",
      },
      {
        pool: savepointPool(c),
        startPayment: failClosedStartPayment,
        captcha: { async verify() {} },
        currencyRail: { load: loadOrderCurrencyRail },
      },
    );

    assert.equal(result.status, "pending_payment");
    assert.equal(result.currency, "USD");
    assert.equal(result.total, "25.50");
    assert.equal(result.fxRateToBob, "6.960000");
    assert.equal(result.priceAudience, "client");
    assert.equal(result.startPayment.ok, false);
    if (!result.startPayment.ok) {
      assert.equal(result.startPayment.code, START_PAYMENT_FAILED);
    }

    const order = await c.query<{
      status: string;
      fx_rate_to_bob: string;
      total: string;
      price_audience: string;
    }>(
      `SELECT status, fx_rate_to_bob::text, total::text, price_audience
       FROM orders WHERE id = $1`,
      [result.orderId],
    );
    assert.equal(order.rows[0].status, "pending_payment");
    assert.equal(order.rows[0].fx_rate_to_bob, "6.960000");
    assert.equal(order.rows[0].total, "25.50");

    const item = await c.query<{
      list_price: string;
      unit_price: string;
      promo_discount_pct: string;
      reseller_discount_pct: string;
      line_total: string;
    }>(
      `SELECT list_price::text, unit_price::text, promo_discount_pct::text,
              reseller_discount_pct::text, line_total::text
       FROM order_items WHERE order_id = $1`,
      [result.orderId],
    );
    assert.equal(item.rows[0].list_price, "25.50");
    assert.equal(item.rows[0].unit_price, "25.50");
    assert.equal(item.rows[0].promo_discount_pct, "0.00");
    assert.equal(item.rows[0].reseller_discount_pct, "0.00");
    assert.equal(item.rows[0].line_total, "25.50");

    const reserved = await c.query(
      `SELECT count(*)::int AS n FROM stock_units
       WHERE variant_id = $1 AND status = 'reserved' AND order_item_id IS NOT NULL`,
      [variantId],
    );
    assert.equal(reserved.rows[0].n, 1);
  });
});

test("AC-PRECIOS-4: expires_at sale de store_settings.reservation_ttl_minutes (10 min), no de una constante", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  await withTestTransaction(await testPool(), async (c) => {
    await seedRate(c);
    await seedRails(c);
    await c.query(`UPDATE store_settings SET reservation_ttl_minutes = 10`);
    const { variantId } = await seedProduct(c, { fulfillment: "manual_chat" });
    const result = await createOrder(
      {
        lines: [{ variantId, quantity: 1 }],
        currency: "USD",
        methodCode: "binance_pay",
        guestEmail: "ttl@test.local",
        idempotencyKey: `ttl-${randomUUID()}`,
        session: null,
        correlationId: randomUUID(),
      },
      {
        pool: savepointPool(c),
        startPayment: okStartPayment,
        captcha: { async verify() {} },
        currencyRail: { load: loadOrderCurrencyRail },
      },
    );

    // AC-PRECIOS-4: expires_at − created_at debe ser el TTL de la fila (10 min), no 20.
    const row = await c.query<{ minutes: number }>(
      `SELECT EXTRACT(EPOCH FROM (expires_at - created_at)) / 60 AS minutes
       FROM orders WHERE id = $1`,
      [result.orderId],
    );
    const diffMinutes = Number(row.rows[0].minutes);
    assert.ok(Math.abs(diffMinutes - 10) < 1, `TTL aplicado ≈ 10 min (fue ${diffMinutes})`);
  });
});

test("AC-PRECIOS-5: (S4) reseller ya no aplica store_settings.reseller_discount_pct; customer = 0", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  await withTestTransaction(await testPool(), async (c) => {
    await seedRate(c);
    await seedRails(c);
    await c.query(`UPDATE store_settings SET reseller_discount_pct = 10`);
    const { variantId } = await seedProduct(c, { fulfillment: "manual_chat", listPrice: "100.00" });
    const deps = { pool: savepointPool(c), startPayment: okStartPayment, captcha: { async verify() {} }, currencyRail: { load: loadOrderCurrencyRail } };

    const customer = await createOrder(
      {
        lines: [{ variantId, quantity: 2 }],
        currency: "USD",
        methodCode: "binance_pay",
        guestEmail: "cli@test.local",
        idempotencyKey: `cli-${randomUUID()}`,
        session: null,
        correlationId: randomUUID(),
      },
      deps,
    );
    assert.equal(customer.priceAudience, "client");
    assert.equal(customer.total, "200.00", "customer no recibe descuento");
    const clientItem = await c.query<{ unit_price: string; list_price: string; reseller_discount_pct: string; line_total: string }>(
      `SELECT unit_price::text, list_price::text, reseller_discount_pct::text, line_total::text
       FROM order_items WHERE order_id = $1`,
      [customer.orderId],
    );
    assert.deepEqual(clientItem.rows[0], {
      unit_price: "100.00",
      list_price: "100.00",
      reseller_discount_pct: "0.00",
      line_total: "200.00",
    });

    const authorizer = await c.query<{ id: string }>(
      `INSERT INTO users (email, password_hash, role) VALUES ($1, 'x', 'admin') RETURNING id`,
      [`admin-${randomUUID().slice(0, 8)}@test.local`],
    );
    const resellerUser = await c.query<{ id: string }>(
      `INSERT INTO users (email, password_hash, role, reseller_authorized_by, reseller_authorized_at)
       VALUES ($1, 'x', 'reseller', $2, now()) RETURNING id`,
      [`reseller-${randomUUID().slice(0, 8)}@test.local`, authorizer.rows[0].id],
    );
    const reseller = await createOrder(
      {
        lines: [{ variantId, quantity: 2 }],
        currency: "USD",
        methodCode: "binance_pay",
        idempotencyKey: `res-${randomUUID()}`,
        session: { userId: resellerUser.rows[0].id, role: "reseller" },
        correlationId: randomUUID(),
      },
      deps,
    );
    assert.equal(reseller.priceAudience, "reseller");
    assert.equal(reseller.total, "200.00", "100 × 2, sin el 10% global");
    const resellerItem = await c.query<{ unit_price: string; list_price: string; reseller_discount_pct: string; line_total: string }>(
      `SELECT unit_price::text, list_price::text, reseller_discount_pct::text, line_total::text
       FROM order_items WHERE order_id = $1`,
      [reseller.orderId],
    );
    assert.deepEqual(resellerItem.rows[0], {
      unit_price: "100.00",
      list_price: "100.00",
      reseller_discount_pct: "0.00",
      line_total: "200.00",
    });

    const order = await c.query<{ subtotal: string; total: string }>(
      `SELECT subtotal::text, total::text FROM orders WHERE id = $1`,
      [reseller.orderId],
    );
    assert.deepEqual(order.rows[0], { subtotal: "200.00", total: "200.00" });
  });
});

test("idempotencia: mismo key+body → mismo orderId; body distinto → CONFLICT", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  await withTestTransaction(await testPool(), async (c) => {
    await seedRate(c);
    await seedRails(c);
    const { variantId } = await seedProduct(c, { fulfillment: "manual_chat" });
    const key = `idem-${randomUUID()}`;
    const deps = {
      pool: savepointPool(c),
      startPayment: okStartPayment,
      captcha: { async verify() {} },
      currencyRail: { load: loadOrderCurrencyRail },
    };
    const first = await createOrder(
      {
        lines: [{ variantId, quantity: 1 }],
        currency: "USD",
        methodCode: "binance_pay",
        guestEmail: "idem@test.local",
        idempotencyKey: key,
        session: null,
        correlationId: randomUUID(),
      },
      deps,
    );
    const second = await createOrder(
      {
        lines: [{ variantId, quantity: 1 }],
        currency: "USD",
        methodCode: "binance_pay",
        guestEmail: "idem@test.local",
        idempotencyKey: key,
        session: null,
        correlationId: randomUUID(),
      },
      deps,
    );
    assert.equal(second.orderId, first.orderId);

    await assert.rejects(
      () =>
        createOrder(
          {
            lines: [{ variantId, quantity: 2 }],
            currency: "USD",
            methodCode: "binance_pay",
            guestEmail: "idem@test.local",
            idempotencyKey: key,
            session: null,
            correlationId: randomUUID(),
          },
          deps,
        ),
      (e: unknown) => e instanceof BusinessError && e.code === IDEMPOTENCY_CONFLICT,
    );
  });
});

test("stock insuficiente + concurrencia SKIP LOCKED: una gana", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  const pool = await testPool();
  const setup = await pool.connect();
  let variantId = "";
  const orderIds: string[] = [];
  try {
    await setup.query("BEGIN");
    await seedRate(setup);
    await seedRails(setup);
    const seeded = await seedProduct(setup, { fulfillment: "own_stock" });
    variantId = seeded.variantId;
    await seedStock(setup, variantId, 1);
    await setup.query("COMMIT");
  } catch (e) {
    try {
      await setup.query("ROLLBACK");
    } catch {
      /* ignore */
    }
    setup.release();
    throw e;
  }
  setup.release();

  try {
    const mk = (email: string, key: string) =>
      createOrder(
        {
          lines: [{ variantId, quantity: 1 }],
          currency: "USD",
          methodCode: "binance_pay",
          guestEmail: email,
          idempotencyKey: key,
          session: null,
          correlationId: randomUUID(),
        },
        {
          pool,
          startPayment: okStartPayment,
          captcha: { async verify() {} },
          currencyRail: { load: loadOrderCurrencyRail },
        },
      );

    const settled = await Promise.allSettled([
      mk("a@test.local", `conc-a-${randomUUID()}`),
      mk("b@test.local", `conc-b-${randomUUID()}`),
    ]);

    const wins = settled.filter((s) => s.status === "fulfilled");
    const losses = settled.filter((s) => s.status === "rejected");
    assert.equal(wins.length, 1, "exactamente un create debe ganar el stock");
    assert.equal(losses.length, 1);
    const err = (losses[0] as PromiseRejectedResult).reason;
    assert.ok(err instanceof BusinessError);
    assert.equal(err.code, INSUFFICIENT_STOCK);
    for (const w of wins) {
      if (w.status === "fulfilled") orderIds.push(w.value.orderId);
    }
  } finally {
    const cleaner = await pool.connect();
    try {
      await cleaner.query("BEGIN");
      if (orderIds.length) {
        await cleaner.query(`DELETE FROM jobs WHERE dedup_key = ANY($1::text[])`, [
          orderIds.map((id) => `order.expire:${id}`),
        ]);
      }
      await cleaner.query(
        `UPDATE stock_units SET status='available', order_item_id=NULL, reserved_until=NULL
         WHERE variant_id = $1`,
        [variantId],
      );
      await cleaner.query(`DELETE FROM stock_units WHERE variant_id = $1`, [variantId]);
      if (orderIds.length) {
        await cleaner.query(`DELETE FROM order_items WHERE order_id = ANY($1::uuid[])`, [
          orderIds,
        ]);
        await cleaner.query(`DELETE FROM orders WHERE id = ANY($1::uuid[])`, [orderIds]);
        await cleaner.query(
          `DELETE FROM idempotency_keys WHERE scope = 'checkout.create_order'`,
        );
      }
      await cleaner.query(`DELETE FROM product_variants WHERE id = $1`, [variantId]);
      await cleaner.query(
        `UPDATE payment_methods SET is_enabled = false WHERE code = 'binance_pay'`,
      );
      await cleaner.query("COMMIT");
    } catch {
      try {
        await cleaner.query("ROLLBACK");
      } catch {
        /* ignore */
      }
    } finally {
      cleaner.release();
    }
  }
});

test("manual_chat con stock_quantity (code_pool/account_pool): descuenta, agotado devuelve VARIANT_UNAVAILABLE y expire restaura", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  await withTestTransaction(await testPool(), async (c) => {
    await seedRate(c);
    await seedRails(c);
    const { variantId } = await seedProduct(c, {
      fulfillment: "manual_chat",
      manualFulfillmentType: "code_pool",
      stockQuantity: 2,
    });
    const deps = {
      pool: savepointPool(c),
      startPayment: okStartPayment,
      captcha: { async verify() {} },
      currencyRail: { load: loadOrderCurrencyRail },
    };
    const email = `mc-${randomUUID()}@test.local`;
    const created = await createOrder(
      {
        lines: [{ variantId, quantity: 2 }],
        currency: "USD",
        methodCode: "binance_pay",
        guestEmail: email,
        idempotencyKey: `mc-${randomUUID()}`,
        session: null,
        correlationId: randomUUID(),
      },
      deps,
    );
    const afterCreate = await c.query<{ stock_quantity: number | null }>(
      `SELECT stock_quantity FROM product_variants WHERE id = $1`,
      [variantId],
    );
    assert.equal(afterCreate.rows[0]?.stock_quantity, 0, "descuenta las unidades del pedido");

    const insufficientEmail = `mc-ins-${randomUUID()}@test.local`;
    await assert.rejects(
      () =>
        createOrder(
          {
            lines: [{ variantId, quantity: 1 }],
            currency: "USD",
            methodCode: "binance_pay",
            guestEmail: insufficientEmail,
            idempotencyKey: `mc-ins-${randomUUID()}`,
            session: null,
            correlationId: randomUUID(),
          },
          deps,
        ),
      (error: unknown) =>
        error instanceof BusinessError && error.code === VARIANT_UNAVAILABLE,
    );
    const noOrder = await c.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM orders WHERE guest_email = $1`,
      [insufficientEmail],
    );
    assert.equal(noOrder.rows[0]?.n, 0, "sin pedido huérfano al fallar el stock");

    const expired = await expireOrder(c, created.orderId);
    assert.equal(expired.expired, true);
    if (expired.expired) assert.equal(expired.releasedStock, 2);
    const afterExpire = await c.query<{ stock_quantity: number | null }>(
      `SELECT stock_quantity FROM product_variants WHERE id = $1`,
      [variantId],
    );
    assert.equal(afterExpire.rows[0]?.stock_quantity, 2, "expire restaura el stock manual");
    const items = await c.query<{ fulfillment_status: string }>(
      `SELECT fulfillment_status FROM order_items WHERE order_id = $1`,
      [created.orderId],
    );
    assert.equal(items.rows[0]?.fulfillment_status, "cancelled");

    const again = await expireOrder(c, created.orderId);
    assert.equal(again.expired, false);
    const afterSecond = await c.query<{ stock_quantity: number | null }>(
      `SELECT stock_quantity FROM product_variants WHERE id = $1`,
      [variantId],
    );
    assert.equal(afterSecond.rows[0]?.stock_quantity, 2, "expire no restaura dos veces");
  });
});

test("manual_chat con stock_quantity (account_pool): concurrencia real ⇒ una gana, una VARIANT_UNAVAILABLE", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  const pool = await testPool();
  const setup = await pool.connect();
  let productId = "";
  let variantId = "";
  const orderIds: string[] = [];
  const keys: string[] = [];
  try {
    await setup.query("BEGIN");
    await seedRate(setup);
    await seedRails(setup);
    const seeded = await seedProduct(setup, {
      fulfillment: "manual_chat",
      manualFulfillmentType: "account_pool",
      stockQuantity: 1,
    });
    productId = seeded.productId;
    variantId = seeded.variantId;
    await setup.query("COMMIT");
  } catch (e) {
    try {
      await setup.query("ROLLBACK");
    } catch {
      /* ignore */
    }
    setup.release();
    throw e;
  }
  setup.release();

  try {
    const mk = (email: string, key: string) => {
      keys.push(key);
      return createOrder(
        {
          lines: [{ variantId, quantity: 1 }],
          currency: "USD",
          methodCode: "binance_pay",
          guestEmail: email,
          idempotencyKey: key,
          session: null,
          correlationId: randomUUID(),
        },
        {
          pool,
          startPayment: okStartPayment,
          captcha: { async verify() {} },
          currencyRail: { load: loadOrderCurrencyRail },
        },
      );
    };

    const settled = await Promise.allSettled([
      mk(`mc-a-${randomUUID()}@test.local`, `mc-conc-a-${randomUUID()}`),
      mk(`mc-b-${randomUUID()}@test.local`, `mc-conc-b-${randomUUID()}`),
    ]);

    const wins = settled.filter((s) => s.status === "fulfilled");
    const losses = settled.filter((s) => s.status === "rejected");
    assert.equal(wins.length, 1, "exactamente un create debe ganar el stock manual");
    assert.equal(losses.length, 1);
    const err = (losses[0] as PromiseRejectedResult).reason;
    assert.ok(err instanceof BusinessError);
    assert.equal(err.code, VARIANT_UNAVAILABLE);
    for (const w of wins) {
      if (w.status === "fulfilled") orderIds.push(w.value.orderId);
    }
    const stock = await pool.query<{ stock_quantity: number | null }>(
      `SELECT stock_quantity FROM product_variants WHERE id = $1`,
      [variantId],
    );
    assert.equal(stock.rows[0]?.stock_quantity, 0);
    const orderCount = await pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM orders WHERE id = ANY($1::uuid[])`,
      [orderIds],
    );
    assert.equal(orderCount.rows[0]?.n, 1);
  } finally {
    const cleaner = await pool.connect();
    try {
      await cleaner.query("BEGIN");
      if (orderIds.length) {
        await cleaner.query(`DELETE FROM jobs WHERE dedup_key = ANY($1::text[])`, [
          orderIds.map((id) => `order.expire:${id}`),
        ]);
        await cleaner.query(`DELETE FROM order_items WHERE order_id = ANY($1::uuid[])`, [
          orderIds,
        ]);
        await cleaner.query(`DELETE FROM orders WHERE id = ANY($1::uuid[])`, [orderIds]);
      }
      if (keys.length) {
        await cleaner.query(
          `DELETE FROM idempotency_keys WHERE scope = 'checkout.create_order' AND key = ANY($1::text[])`,
          [keys],
        );
      }
      if (variantId) {
        await cleaner.query(`DELETE FROM product_variants WHERE id = $1`, [variantId]);
      }
      if (productId) {
        await cleaner.query(`DELETE FROM products WHERE id = $1`, [productId]);
      }
      await cleaner.query(
        `UPDATE payment_methods SET is_enabled = false WHERE code = 'binance_pay'`,
      );
      await cleaner.query("COMMIT");
    } catch {
      try {
        await cleaner.query("ROLLBACK");
      } catch {
        /* ignore */
      }
    } finally {
      cleaner.release();
    }
  }
});

// --- precios-region-entrega-billetera-usd S6/S8 ---------------------------------

/** Alta por el mismo esquema y operación que usa el admin. */
async function seedAdminPoolProduct(
  c: PoolClient,
  manualFulfillmentType: "account_pool" | "code_pool",
  fulfillmentType: "own_stock" | "manual_chat",
): Promise<{ productId: string; variantId: string }> {
  const slug = `dm-${randomUUID().slice(0, 8)}`;
  const parsed = productCreateSchema.safeParse({
    title: `P-${slug}`,
    slug,
    status: "active",
    manualFulfillmentType,
    initialVariant: {
      fulfillmentType,
      ...(fulfillmentType === "own_stock" ? { stockText: "DM-1" } : {}),
      pricing: { baseUsd: "10.00", markups: { boliviaClient: "0", foreignClient: "0", boliviaReseller: "0", foreignReseller: "0" } },
    },
  });
  assert.ok(parsed.success, "el alta acepta el modo de entrega");
  const created = await createProduct(c, parsed.data);
  const productId = String(created.data.id);
  const [variant] = await listVariants(c, { productId });
  await updateVariant(c, { id: variant.id, isEnabled: true });
  return { productId, variantId: variant.id };
}

function buyLines(pool: CreateOrderDeps["pool"], lines: Array<{ variantId: string; quantity: number }>, key: string) {
  return createOrder(
    {
      lines,
      currency: "USD",
      methodCode: "binance_pay",
      guestEmail: `dm-${randomUUID()}@test.local`,
      idempotencyKey: key,
      session: null,
      correlationId: randomUUID(),
    },
    {
      pool,
      startPayment: okStartPayment,
      captcha: { async verify() {} },
      currencyRail: { load: loadOrderCurrencyRail },
    },
  );
}

test("S8: pedido mixto reserva la unidad inmediata, no descuenta el manual ilimitado y revierte entero", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  await withTestTransaction(await testPool(), async (c) => {
    await seedRate(c);
    await seedRails(c);
    const immediate = await seedAdminPoolProduct(c, "code_pool", "own_stock");
    const manual = await seedAdminPoolProduct(c, "account_pool", "manual_chat");
    const capped = await seedProduct(c, { fulfillment: "manual_chat", manualFulfillmentType: "manual_topup", stockQuantity: 1 });
    await seedStock(c, immediate.variantId, 1);
    const pool = savepointPool(c);

    await assert.rejects(
      () =>
        buyLines(
          pool,
          [
            { variantId: capped.variantId, quantity: 1 },
            { variantId: immediate.variantId, quantity: 2 },
          ],
          `dm-fail-${randomUUID()}`,
        ),
      // La variante inmediata es de stock unitario: cantidad 2 se rechaza en validación
      // antes de reservar, y el descuento manual previo debe revertirse igual.
      (error: unknown) => error instanceof BusinessError && error.code === VALIDATION_FAILED,
    );
    const untouched = await c.query<{ stock_quantity: number }>(
      `SELECT stock_quantity FROM product_variants WHERE id = $1`,
      [capped.variantId],
    );
    assert.equal(untouched.rows[0].stock_quantity, 1, "el fallo parcial revierte el descuento manual");

    const created = await buyLines(
      pool,
      [
        { variantId: immediate.variantId, quantity: 1 },
        { variantId: manual.variantId, quantity: 3 },
      ],
      `dm-mix-${randomUUID()}`,
    );
    const items = await c.query<{ variant_id: string; fulfillment_type: string; reserved: number }>(
      `SELECT oi.variant_id, oi.fulfillment_type,
              (SELECT count(*)::int FROM stock_units su WHERE su.order_item_id = oi.id AND su.status = 'reserved') AS reserved
         FROM order_items oi WHERE oi.order_id = $1 ORDER BY oi.fulfillment_type DESC`,
      [created.orderId],
    );
    assert.deepEqual(items.rows, [
      { variant_id: immediate.variantId, fulfillment_type: "own_stock", reserved: 1 },
      { variant_id: manual.variantId, fulfillment_type: "manual_chat", reserved: 0 },
    ]);
    const stock = await c.query<{ stock_quantity: number | null }>(
      `SELECT stock_quantity FROM product_variants WHERE id = $1`,
      [manual.variantId],
    );
    assert.equal(stock.rows[0].stock_quantity, null);
    assert.equal((await expireOrder(c, created.orderId)).expired, true);
    const unit = await c.query<{ status: string }>(`SELECT status FROM stock_units WHERE variant_id = $1`, [
      immediate.variantId,
    ]);
    assert.equal(unit.rows[0].status, "available");
  });
});

test("S10: concurrencia real por la última unidad de un producto inmediato ⇒ una sola gana", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("playnex_test no disponible");
    return;
  }
  const pool = await testPool();
  const setup = await pool.connect();
  let seeded: { productId: string; variantId: string };
  try {
    await setup.query("BEGIN");
    await seedRate(setup);
    await seedRails(setup);
    seeded = await seedAdminPoolProduct(setup, "account_pool", "own_stock");
    await seedStock(setup, seeded.variantId, 1);
    await setup.query("COMMIT");
  } catch (error) {
    await setup.query("ROLLBACK");
    throw error;
  } finally {
    setup.release();
  }
  const keys = [0, 1, 2].map((i) => `dm-conc-${i}-${randomUUID()}`);
  try {
    const settled = await Promise.allSettled(
      keys.map((key) => buyLines(pool, [{ variantId: seeded.variantId, quantity: 1 }], key)),
    );
    assert.equal(settled.filter((s) => s.status === "fulfilled").length, 1);
    for (const result of settled) {
      if (result.status === "rejected") {
        assert.ok(result.reason instanceof BusinessError);
        assert.equal(result.reason.code, VARIANT_UNAVAILABLE);
      }
    }
    const reserved = await pool.query<{ status: string; items: number }>(
      `SELECT status, (SELECT count(*)::int FROM order_items WHERE variant_id = $1) AS items
         FROM stock_units WHERE variant_id = $1`,
      [seeded.variantId],
    );
    assert.deepEqual(reserved.rows, [{ status: "reserved", items: 1 }]);
  } finally {
    const orders = await pool.query<{ order_id: string }>(
      `SELECT DISTINCT order_id FROM order_items WHERE variant_id = $1`,
      [seeded.variantId],
    );
    const orderIds = orders.rows.map((row) => row.order_id);
    await pool.query(`DELETE FROM stock_units WHERE variant_id = $1`, [seeded.variantId]);
    await pool.query(`DELETE FROM jobs WHERE dedup_key = ANY($1::text[])`, [orderIds.map((id) => `order.expire:${id}`)]);
    await pool.query(`DELETE FROM order_items WHERE order_id = ANY($1::uuid[])`, [orderIds]);
    await pool.query(`DELETE FROM orders WHERE id = ANY($1::uuid[])`, [orderIds]);
    await pool.query(`DELETE FROM idempotency_keys WHERE scope = 'checkout.create_order' AND key = ANY($1::text[])`, [keys]);
    await pool.query(`DELETE FROM product_variants WHERE id = $1`, [seeded.variantId]);
    await pool.query(`DELETE FROM products WHERE id = $1`, [seeded.productId]);
    await pool.query(`UPDATE payment_methods SET is_enabled = false WHERE code = 'binance_pay'`);
  }
});
