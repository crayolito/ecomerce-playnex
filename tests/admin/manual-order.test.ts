/**
 * F4 — alta manual de pedidos por admin (S5). Precios de servidor (no del
 * cliente), stock reservado, atomicidad con ítems, origen/creador y auditoría.
 * Nivel 3: PG real, cada test en una TX con ROLLBACK.
 */
import { FIXED_PRICE_PAIR_COLUMNS, fixedPricePairSql } from "../helpers/pricing-fixtures.ts";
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
import { createManualOrder } from "../../src/features/admin/application/create-manual-order.ts";
import { expireOrder } from "../../src/features/checkout/lib/expire-order.ts";
import type { AdminDeps } from "../../src/features/admin/data/admin-mutation.ts";
import type { SessionDTO } from "../../src/lib/session/types.ts";

const available = isHappyPathAvailable();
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

type TestDeps = AdminDeps & { enterRequestScope: () => Promise<void> };

/** `runAdminMutation` pide un pool con connect()/query() pero SIN controlar TX acá:
 *  cada test corre en una TX con ROLLBACK, así que el `connect()` devuelve un
 *  cliente "sin BEGIN/COMMIT propios" (savetouch via SAVEPOINT se maneja abajo). */
function depsFor(client: PoolClient, session: SessionDTO | null): TestDeps {
  const txWrapper = {
    query: (text: string, params?: unknown[]) => {
      if (text === "BEGIN") return client.query("SAVEPOINT manual_order");
      if (text === "COMMIT") return client.query("RELEASE SAVEPOINT manual_order");
      if (text === "ROLLBACK") return client.query("ROLLBACK TO SAVEPOINT manual_order");
      return client.query(text, params);
    },
    release: () => {},
  };
  return {
    getSession: async () => session,
    getIp: async () => "203.0.113.7",
    getCorrelationId: async () => "corr-manual-order",
    pool: {
      connect: async () => txWrapper as unknown as PoolClient,
      query: (text: string, params?: unknown[]) => client.query(text, params),
    } as AdminDeps["pool"],
    invalidate: () => {},
    securitySink: () => {},
    enterRequestScope: async () => {},
  };
}

async function seedAdmin(c: PoolClient): Promise<SessionDTO> {
  const userId = randomUUID();
  await c.query(`INSERT INTO users (id, email, password_hash, role) VALUES ($1, $2, 'x', 'admin')`, [
    userId,
    `admin-${userId}@test.local`,
  ]);
  return { userId, role: "admin" };
}

async function seedUser(c: PoolClient, role: "customer" | "reseller"): Promise<{ id: string; email: string }> {
  const id = randomUUID();
  const email = `u-${id}@test.local`;
  // `ck_reseller_authorized` y `ck_reseller_not_self` exigen un admin distinto como autorizador.
  let authorizedBy: string | null = null;
  if (role === "reseller") {
    const adminId = randomUUID();
    await c.query(`INSERT INTO users (id, email, password_hash, role) VALUES ($1, $2, 'x', 'admin')`, [
      adminId,
      `admin-${adminId}@test.local`,
    ]);
    authorizedBy = adminId;
  }
  await c.query(
    `INSERT INTO users (id, email, password_hash, role, reseller_authorized_by, reseller_authorized_at)
     VALUES ($1, $2, 'x', $3, $4::uuid, CASE WHEN $4::uuid IS NULL THEN NULL ELSE now() END)`,
    [id, email, role, authorizedBy],
  );
  return { id, email };
}

async function seedRate(c: PoolClient): Promise<void> {
  await c.query(
    `INSERT INTO exchange_rates (base_currency, quote_currency, rate, note)
     VALUES ('USD', 'BOB', '6.960000'::numeric, 'manual-order-test')`,
  );
}

type SeedVariantInput = {
  fulfillmentType?: "own_stock" | "manual_chat";
  clientUsd?: string;
  resellerUsd?: string;
  stockUnits?: number;
  stockQuantity?: number | null;
  inputSchema?: unknown;
  variantInputSchema?: unknown;
  manualFulfillmentType?: string | null;
};

/** Variante con precios de servidor; reserva una sesión reseller explícita. */
async function seedVariant(c: PoolClient, input: SeedVariantInput = {}): Promise<string> {
  const slug = `mo-${randomUUID().slice(0, 8)}`;
  const product = await c.query<{ id: string }>(
    `INSERT INTO products (title, slug, status, description, manual_fulfillment_type, input_schema)
     VALUES ($1, $2, 'active', 't', $3, $4::jsonb) RETURNING id`,
    [
      `P-${slug}`,
      slug,
      input.manualFulfillmentType ?? null,
      JSON.stringify(input.inputSchema ?? []),
    ],
  );
  const variant = await c.query<{ id: string }>(
    `INSERT INTO product_variants (
       product_id, name, fulfillment_type, price_mode, list_price, is_enabled, input_schema,
       ${FIXED_PRICE_PAIR_COLUMNS}
     ) VALUES ($1, 'v1', $2, 'fixed', '100.00', true, $5::jsonb,
               ${fixedPricePairSql("$3", "$4")})
    RETURNING id`,
    [
      product.rows[0].id,
      input.fulfillmentType ?? "own_stock",
      input.clientUsd ?? "100.00",
      input.resellerUsd ?? "90.00",
      JSON.stringify(input.variantInputSchema ?? []),
    ],
  );
  const variantId = variant.rows[0].id;
  if (input.stockQuantity !== undefined && input.stockQuantity !== null) {
    await c.query(
      `UPDATE product_variants SET stock_quantity = $2 WHERE id = $1`,
      [variantId, input.stockQuantity],
    );
  }
  if (input.fulfillmentType !== "manual_chat") {
    for (let i = 0; i < (input.stockUnits ?? 2); i += 1) {
      const payload = Buffer.from(`u-${randomUUID()}`);
      await c.query(
        `INSERT INTO stock_units (variant_id, payload_enc, content_hash, status) VALUES ($1, $2, $3, 'available')`,
        [variantId, payload, createHash("sha256").update(payload).digest()],
      );
    }
  }
  return variantId;
}

test("alta manual con precios de servidor, origen admin, creador y auditoría", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    await seedRate(c);
    const admin = await seedAdmin(c);
    const variantId = await seedVariant(c, { clientUsd: "100.00" });

    const result = await createManualOrder(depsFor(c, admin), {
      priceRegion: "foreign",
      buyerType: "guest",
      guestEmail: "manual-guest@test.local",
      currency: "USD",
      status: "paid",
      lines: [{ variantId, quantity: 2 }],
    });

    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.data.origin, "admin");
    assert.equal(result.data.total, "200.00", "total de servidor: 2 × 100.00");

    const order = await c.query<{
      origin: string;
      created_by_admin_id: string;
      buyer_type: string;
      guest_email: string;
      status: string;
      total: string;
      subtotal: string;
      discount_total: string;
      price_audience: string;
    }>(
      `SELECT origin, created_by_admin_id::text AS created_by_admin_id, buyer_type,
              guest_email::text AS guest_email, status, total::text AS total,
              subtotal::text AS subtotal, discount_total::text AS discount_total,
              price_audience
         FROM orders WHERE id = $1`,
      [result.data.id],
    );
    const row = order.rows[0];
    assert.ok(row);
    assert.equal(row.origin, "admin");
    assert.equal(row.created_by_admin_id, admin.userId);
    assert.equal(row.buyer_type, "guest");
    assert.equal(row.guest_email, "manual-guest@test.local");
    assert.equal(row.status, "paid");
    assert.equal(row.total, "200.00");
    assert.equal(row.subtotal, "200.00");
    assert.equal(row.discount_total, "0.00");
    assert.equal(row.price_audience, "client");

    const items = await c.query<{ unit_price: string; line_total: string; fulfillment_status: string }>(
      `SELECT unit_price::text AS unit_price, line_total::text AS line_total, fulfillment_status
         FROM order_items WHERE order_id = $1`,
      [result.data.id],
    );
    assert.equal(items.rows[0]?.unit_price, "100.00");
    assert.equal(items.rows[0]?.line_total, "200.00");

    const audit = await c.query<{ action: string; actor_user_id: string }>(
      `SELECT action, actor_user_id::text AS actor_user_id FROM audit_log
        WHERE entity_id = $1 AND action = 'orders.manual_create'`,
      [result.data.id],
    );
    assert.equal(audit.rows[0]?.actor_user_id, admin.userId);

    const reserved = await c.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM stock_units WHERE variant_id = $1 AND status = 'reserved'`,
      [variantId],
    );
    assert.equal(reserved.rows[0]?.count, "2", "reserva 2 unidades own_stock");
  });
});

test("comprador reseller aplica precio de revendedor sin descuento global (audiencia reseller)", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    await seedRate(c);
    const admin = await seedAdmin(c);
    const reseller = await seedUser(c, "reseller");
    await c.query(`UPDATE store_settings SET reseller_discount_pct = '10.00' WHERE id = true`);
    const variantId = await seedVariant(c, { clientUsd: "100.00", resellerUsd: "90.00" });

    const result = await createManualOrder(depsFor(c, admin), {
      priceRegion: "foreign",
      buyerType: "reseller",
      userId: reseller.id,
      currency: "USD",
      status: "pending_payment",
      lines: [{ variantId, quantity: 1 }],
    });

    assert.equal(result.ok, true);
    if (!result.ok) return;
    // S4: precio reseller (90.00); el descuento global configurado (10%) ya no se aplica.
    assert.equal(result.data.total, "90.00");

    const order = await c.query<{ price_audience: string; buyer_type: string; user_id: string; origin: string }>(
      `SELECT price_audience, buyer_type, user_id::text AS user_id, origin FROM orders WHERE id = $1`,
      [result.data.id],
    );
    assert.equal(order.rows[0]?.price_audience, "reseller");
    assert.equal(order.rows[0]?.buyer_type, "reseller");
    assert.equal(order.rows[0]?.user_id, reseller.id);
    assert.equal(order.rows[0]?.origin, "admin");
  });
});

test("validaciones y authz: guest sin email, registrado sin userId, sin sesión y customer", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    await seedRate(c);
    const admin = await seedAdmin(c);
    const variantId = await seedVariant(c);

    const noEmail = await createManualOrder(depsFor(c, admin), {
      priceRegion: "foreign",
      buyerType: "guest",
      currency: "USD",
      lines: [{ variantId, quantity: 1 }],
    });
    assert.equal(noEmail.ok, false);

    const noUser = await createManualOrder(depsFor(c, admin), {
      priceRegion: "foreign",
      buyerType: "customer",
      currency: "USD",
      lines: [{ variantId, quantity: 1 }],
    });
    assert.equal(noUser.ok, false);

    const noLines = await createManualOrder(depsFor(c, admin), {
      priceRegion: "foreign",
      buyerType: "guest",
      guestEmail: "x@test.local",
      currency: "USD",
      lines: [],
    });
    assert.equal(noLines.ok, false);

    const legacyBob = await createManualOrder(depsFor(c, admin), {
      priceRegion: "foreign",
      buyerType: "guest",
      guestEmail: "x@test.local",
      currency: "BOB",
      lines: [{ variantId, quantity: 1 }],
    });
    assert.equal(legacyBob.ok, false);
    if (!legacyBob.ok) assert.equal(legacyBob.error.code, "VALIDATION_FAILED");

    const anonymous = await createManualOrder(depsFor(c, null), {
      priceRegion: "foreign",
      buyerType: "guest",
      guestEmail: "x@test.local",
      currency: "USD",
      lines: [{ variantId, quantity: 1 }],
    });
    assert.equal(anonymous.ok, false);
    if (!anonymous.ok) assert.equal(anonymous.error.code, "UNAUTHENTICATED");

    const customer = await createManualOrder(depsFor(c, { userId: randomUUID(), role: "customer" }), {
      priceRegion: "foreign",
      buyerType: "guest",
      guestEmail: "x@test.local",
      currency: "USD",
      lines: [{ variantId, quantity: 1 }],
    });
    assert.equal(customer.ok, false);
    if (!customer.ok) assert.equal(customer.error.code, "FORBIDDEN");
  });
});

test("atomicidad: stock insuficiente revierte pedido, ítems y auditoría", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    await seedRate(c);
    const admin = await seedAdmin(c);
    const variantId = await seedVariant(c, { fulfillmentType: "own_stock", stockUnits: 1 });
    const email = `atomic-${randomUUID().slice(0, 8)}@test.local`;

    const result = await createManualOrder(depsFor(c, admin), {
      priceRegion: "foreign",
      buyerType: "guest",
      guestEmail: email,
      currency: "USD",
      lines: [{ variantId, quantity: 2 }],
    });
    assert.equal(result.ok, false);

    const orders = await c.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM orders WHERE guest_email = $1`,
      [email],
    );
    assert.equal(orders.rows[0]?.count, "0", "no queda pedido huérfano");
    const audit = await c.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM audit_log WHERE action = 'orders.manual_create' AND correlation_id = 'corr-manual-order'`,
    );
    assert.equal(audit.rows[0]?.count, "0", "no queda auditoría sin pedido");
  });
});

test("alta manual exige requeridos y claves sin validar formato (allowNumber solo manual_topup)", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    await seedRate(c);
    const admin = await seedAdmin(c);
    const schema = [
      { key: "player_id", label: "ID", required: true, type: "text" },
      { key: "amount", label: "Monto", required: true, type: "number" },
    ];
    const topupVariant = await seedVariant(c, {
      fulfillmentType: "manual_chat",
      manualFulfillmentType: "manual_topup",
      inputSchema: schema,
    });
    const email = `mo-val-${randomUUID()}@test.local`;

    const missing = await createManualOrder(depsFor(c, admin), {
      priceRegion: "foreign",
      buyerType: "guest",
      guestEmail: email,
      currency: "USD",
      status: "paid",
      lines: [{ variantId: topupVariant, quantity: 1 }],
    });
    assert.equal(missing.ok, false);
    if (!missing.ok) assert.equal(missing.error.code, "INPUT_DATA_INVALID");

    const extra = await createManualOrder(depsFor(c, admin), {
      priceRegion: "foreign",
      buyerType: "guest",
      guestEmail: email,
      currency: "USD",
      status: "paid",
      lines: [
        {
          variantId: topupVariant,
          quantity: 1,
          inputData: { player_id: "p1", amount: "10", extra: "x" },
        },
      ],
    });
    assert.equal(extra.ok, false);
    if (!extra.ok) assert.equal(extra.error.code, "INPUT_DATA_INVALID");

    const noOrders = await c.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM orders WHERE guest_email = $1`,
      [email],
    );
    assert.equal(noOrders.rows[0]?.n, 0, "no crea pedido con input inválido");

    const valid = await createManualOrder(depsFor(c, admin), {
      priceRegion: "foreign",
      buyerType: "guest",
      guestEmail: email,
      currency: "USD",
      status: "paid",
      lines: [
        {
          variantId: topupVariant,
          quantity: 1,
          inputData: { player_id: " p1 ", amount: " 10.5 " },
        },
      ],
    });
    assert.equal(valid.ok, true);
    if (!valid.ok) return;
    const item = await c.query<{ input_data: Record<string, string> }>(
      `SELECT input_data FROM order_items WHERE order_id = $1`,
      [valid.data.id],
    );
    assert.deepEqual(item.rows[0]?.input_data, { player_id: "p1", amount: "10.5" });

    const malformed = await createManualOrder(depsFor(c, admin), {
      priceRegion: "foreign",
      buyerType: "guest",
      guestEmail: `mo-val-format-${randomUUID()}@test.local`,
      currency: "USD",
      status: "paid",
      lines: [
        {
          variantId: topupVariant,
          quantity: 1,
          inputData: { player_id: " p2 ", amount: " diez " },
        },
      ],
    });
    assert.equal(malformed.ok, true, JSON.stringify(malformed));
    if (malformed.ok) {
      const malformedItem = await c.query<{ input_data: Record<string, string> }>(
        `SELECT input_data FROM order_items WHERE order_id = $1`,
        [malformed.data.id],
      );
      assert.deepEqual(malformedItem.rows[0]?.input_data, {
        player_id: "p2",
        amount: "diez",
      });
    }

    const accountVariant = await seedVariant(c, {
      fulfillmentType: "manual_chat",
      manualFulfillmentType: "account_pool",
      inputSchema: [{ key: "qty", label: "Cantidad", required: true, type: "number" }],
    });
    const notAllowed = await createManualOrder(depsFor(c, admin), {
      priceRegion: "foreign",
      buyerType: "guest",
      guestEmail: `mo-val2-${randomUUID()}@test.local`,
      currency: "USD",
      status: "paid",
      lines: [{ variantId: accountVariant, quantity: 1, inputData: { qty: "12" } }],
    });
    assert.equal(notAllowed.ok, false);
    if (!notAllowed.ok) assert.equal(notAllowed.error.code, "INPUT_DATA_INVALID");
  });
});

test("alta manual account_pool/code_pool: products.input_schema=[] no pide campos aunque la variante tenga schema legado", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    await seedRate(c);
    const admin = await seedAdmin(c);
    for (const manualFulfillmentType of ["account_pool", "code_pool"] as const) {
      const variantId = await seedVariant(c, {
        fulfillmentType: "manual_chat",
        manualFulfillmentType,
        inputSchema: [],
        variantInputSchema: [
          { key: "qty", label: "Cantidad", required: true, type: "number" },
        ],
        stockQuantity: 1,
      });
      const result = await createManualOrder(depsFor(c, admin), {
        priceRegion: "foreign",
        buyerType: "guest",
        guestEmail: `mo-legacy-${manualFulfillmentType}-${randomUUID()}@test.local`,
        currency: "USD",
        status: "paid",
        lines: [{ variantId, quantity: 1 }],
      });
      assert.equal(result.ok, true, JSON.stringify(result));
      if (!result.ok) return;
      const item = await c.query<{ input_data: Record<string, unknown> }>(
        `SELECT input_data FROM order_items WHERE order_id = $1`,
        [result.data.id],
      );
      assert.deepEqual(item.rows[0]?.input_data, {}, manualFulfillmentType);
      const stock = await c.query<{ stock_quantity: number | null }>(
        `SELECT stock_quantity FROM product_variants WHERE id = $1`,
        [variantId],
      );
      assert.equal(stock.rows[0]?.stock_quantity, 0, manualFulfillmentType);

      const outOfStock = await createManualOrder(depsFor(c, admin), {
        priceRegion: "foreign",
        buyerType: "guest",
        guestEmail: `mo-legacy-out-${manualFulfillmentType}-${randomUUID()}@test.local`,
        currency: "USD",
        status: "paid",
        lines: [{ variantId, quantity: 1 }],
      });
      assert.equal(outOfStock.ok, false, manualFulfillmentType);
      if (!outOfStock.ok) {
        assert.equal(outOfStock.error.code, "INSUFFICIENT_STOCK", manualFulfillmentType);
      }
    }
  });
});

test("alta manual pending_payment encola order.expire; paid no", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    await seedRate(c);
    const admin = await seedAdmin(c);
    const variantId = await seedVariant(c, { stockUnits: 3 });

    const pending = await createManualOrder(depsFor(c, admin), {
      priceRegion: "foreign",
      buyerType: "guest",
      guestEmail: `mo-exp-${randomUUID()}@test.local`,
      currency: "USD",
      status: "pending_payment",
      lines: [{ variantId, quantity: 1 }],
    });
    assert.equal(pending.ok, true);
    if (!pending.ok) return;

    const job = await c.query<{
      queue: string;
      type: string;
      payload: { orderId?: string };
      same_run_at: boolean;
      status: string;
    }>(
      `SELECT j.queue, j.type, j.payload, j.status, (j.run_at = o.expires_at) AS same_run_at
         FROM jobs j JOIN orders o ON o.id = $1
        WHERE j.dedup_key = $2`,
      [pending.data.id, `order.expire:${pending.data.id}`],
    );
    assert.equal(job.rows[0]?.queue, "checkout");
    assert.equal(job.rows[0]?.type, "order.expire");
    assert.equal(job.rows[0]?.payload.orderId, pending.data.id);
    assert.equal(job.rows[0]?.status, "pending");
    assert.equal(job.rows[0]?.same_run_at, true);

    const paid = await createManualOrder(depsFor(c, admin), {
      priceRegion: "foreign",
      buyerType: "guest",
      guestEmail: `mo-paid-${randomUUID()}@test.local`,
      currency: "USD",
      status: "paid",
      lines: [{ variantId, quantity: 1 }],
    });
    assert.equal(paid.ok, true);
    if (!paid.ok) return;
    const noJob = await c.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM jobs WHERE dedup_key = $1`,
      [`order.expire:${paid.data.id}`],
    );
    assert.equal(noJob.rows[0]?.n, 0);
  });
});

test("manual_chat con stock_quantity: alta descuenta, insuficiente revierte y expire restaura", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    await seedRate(c);
    const admin = await seedAdmin(c);
    const variantId = await seedVariant(c, {
      fulfillmentType: "manual_chat",
      manualFulfillmentType: "account_pool",
      stockQuantity: 2,
    });

    const created = await createManualOrder(depsFor(c, admin), {
      priceRegion: "foreign",
      buyerType: "guest",
      guestEmail: `mo-stock-${randomUUID()}@test.local`,
      currency: "USD",
      status: "pending_payment",
      lines: [{ variantId, quantity: 2 }],
    });
    assert.equal(created.ok, true);
    if (!created.ok) return;
    const afterCreate = await c.query<{ stock_quantity: number | null }>(
      `SELECT stock_quantity FROM product_variants WHERE id = $1`,
      [variantId],
    );
    assert.equal(afterCreate.rows[0]?.stock_quantity, 0);

    const email = `mo-ins-${randomUUID()}@test.local`;
    const insufficient = await createManualOrder(depsFor(c, admin), {
      priceRegion: "foreign",
      buyerType: "guest",
      guestEmail: email,
      currency: "USD",
      lines: [{ variantId, quantity: 1 }],
    });
    assert.equal(insufficient.ok, false);
    if (!insufficient.ok) assert.equal(insufficient.error.code, "INSUFFICIENT_STOCK");
    const noOrder = await c.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM orders WHERE guest_email = $1`,
      [email],
    );
    assert.equal(noOrder.rows[0]?.n, 0);

    const expired = await expireOrder(c, created.data.id);
    assert.equal(expired.expired, true);
    const afterExpire = await c.query<{ stock_quantity: number | null }>(
      `SELECT stock_quantity FROM product_variants WHERE id = $1`,
      [variantId],
    );
    assert.equal(afterExpire.rows[0]?.stock_quantity, 2);
    const item = await c.query<{ fulfillment_status: string }>(
      `SELECT fulfillment_status FROM order_items WHERE order_id = $1`,
      [created.data.id],
    );
    assert.equal(item.rows[0]?.fulfillment_status, "cancelled");

    const again = await expireOrder(c, created.data.id);
    assert.equal(again.expired, false);
    const second = await c.query<{ stock_quantity: number | null }>(
      `SELECT stock_quantity FROM product_variants WHERE id = $1`,
      [variantId],
    );
    assert.equal(second.rows[0]?.stock_quantity, 2, "no restaura dos veces");

    const paid = await createManualOrder(depsFor(c, admin), {
      priceRegion: "foreign",
      buyerType: "guest",
      guestEmail: `mo-stock-paid-${randomUUID()}@test.local`,
      currency: "USD",
      status: "paid",
      lines: [{ variantId, quantity: 1 }],
    });
    assert.equal(paid.ok, true);
    const afterPaid = await c.query<{ stock_quantity: number | null }>(
      `SELECT stock_quantity FROM product_variants WHERE id = $1`,
      [variantId],
    );
    assert.equal(afterPaid.rows[0]?.stock_quantity, 1);
  });
});
