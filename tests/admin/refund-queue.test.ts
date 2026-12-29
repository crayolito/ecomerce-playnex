/**
 * U4 — cola de reembolsos (AC-ORD-7/16, AC-SEC-6): FIFO por ítem, filtros,
 * enmascarado y allowlist. PG real, cada test en una TX con ROLLBACK.
 */
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import type { Pool, PoolClient } from "pg";
import {
  ensureSchemaOnce,
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
  withTestTransaction,
} from "../../scripts/pg-test-harness.mjs";
import { listRefundQueue } from "../../src/features/admin/application/list-refund-queue.ts";
import type { AdminDeps } from "../../src/features/admin/data/admin-mutation.ts";
import { FORBIDDEN, UNAUTHENTICATED } from "../../src/lib/errors/codes.ts";
import type { SessionDTO } from "../../src/lib/session/types.ts";


/**
 * Fechas del fixture relativas al ahora: la BD de test es compartida y acumula
 * filas con `now()`, así que lo sembrado tiene que quedar por encima sin fijar
 * un año lejano (un "2030" fijo deja de estar en el futuro cuando el reloj se
 * acerca y ordena por un rango que ninguna regla de negocio contempla).
 */
function at(offsetMinutes: number): string {
  return new Date(Date.now() + offsetMinutes * 60_000).toISOString();
}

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

function depsFor(client: PoolClient, session: SessionDTO | null): TestDeps {
  return {
    getSession: async () => session,
    getIp: async () => "203.0.113.11",
    pool: { query: (text: string, params?: unknown[]) => client.query(text, params) } as AdminDeps["pool"],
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

type SeedInput = {
  userId?: string | null;
  email?: string | null;
  fullName?: string | null;
  anonymized?: boolean;
  itemStatus?: string;
  guestWhatsapp?: string | null;
};

type OrderFixture = { orderId: string; itemId: string; paymentId: string };

async function seedOrderWithItem(c: PoolClient, input: SeedInput = {}): Promise<OrderFixture> {
  const userId = input.userId ?? null;
  if (userId) {
    await c.query(
      `INSERT INTO users (id, email, password_hash, role, full_name, anonymized_at)
       VALUES ($1, $2, 'x', 'customer', $3, $4::timestamptz)`,
      [
        userId,
        `u-${userId}@test.local`,
        input.fullName ?? null,
        input.anonymized ? new Date().toISOString() : null,
      ],
    );
  }
  const order = await c.query<{ id: string }>(
    `INSERT INTO orders (
       user_id, guest_email, buyer_type, access_token_hash, status,
       currency, subtotal, discount_total, total, price_audience, fx_rate_to_bob
     ) VALUES ($1, $2, $3, $4, 'paid', 'BOB', 10, 0, 10, 'client', '6.960000')
     RETURNING id`,
    [
      userId,
      userId ? null : (input.email ?? `g-${randomUUID().slice(0, 8)}@test.local`),
      userId ? "customer" : "guest",
      createHash("sha256").update(randomUUID()).digest(),
    ],
  );
  const orderId = order.rows[0].id;
  const productId = randomUUID();
  await c.query(`INSERT INTO products (id, title, slug, status) VALUES ($1, $2, $3, 'active')`, [
    productId,
    `P ${productId}`,
    `p-${productId}`,
  ]);
  const variantId = randomUUID();
  await c.query(
    `INSERT INTO product_variants (id, product_id, name, fulfillment_type, price_mode, list_price, is_enabled)
     VALUES ($1, $2, 'v', 'own_stock', 'fixed', 10, true)`,
    [variantId, productId],
  );
  const item = await c.query<{ id: string }>(
    `INSERT INTO order_items (
       order_id, variant_id, product_title, variant_name, fulfillment_type,
       quantity, list_price, unit_price, line_total, fulfillment_status
     ) VALUES ($1, $2, 'Gift Card', 'v', 'own_stock', 1, 10, 10, 10, $3)
     RETURNING id`,
    [orderId, variantId, input.itemStatus ?? "delivered"],
  );
  const payment = await c.query<{ id: string }>(
    `INSERT INTO payments (order_id, method_code, status, currency, amount_expected, amount_received, amount_bob, confirmed_at)
     VALUES ($1, 'qr_bob', 'confirmed', 'BOB', 10, 10, 69.60, now())
     RETURNING id`,
    [orderId],
  );
  return { orderId, itemId: item.rows[0].id, paymentId: payment.rows[0].id };
}

async function seedRefund(
  c: PoolClient,
  fixture: OrderFixture,
  opts: {
    status?: "requested" | "approved" | "done" | "rejected";
    destination?: "wallet" | "original_method";
    amountBob?: string;
    createdAt?: string;
    guestWhatsapp?: string | null;
    /** Usuario real para `approved_by`/`processed_by` (FK a `users`). */
    actorId?: string;
  } = {},
): Promise<string> {
  const status = opts.status ?? "requested";
  const processed = status === "done" || status === "rejected";
  const actor = opts.actorId ?? null;
  const refund = await c.query<{ id: string }>(
    `INSERT INTO refunds (
       order_id, payment_id, order_item_id, amount_bob, destination, status,
       approved_by, approved_at, processed_by, processed_at, guest_whatsapp, created_at
     ) VALUES ($1, $2, $3, $4::numeric, $5, $6, $7, $8::timestamptz, $9, $10::timestamptz, $11, $12::timestamptz)
     RETURNING id`,
    [
      fixture.orderId,
      fixture.paymentId,
      fixture.itemId,
      opts.amountBob ?? "69.60",
      opts.destination ?? "wallet",
      status,
      status === "approved" || status === "done" ? actor : null,
      status === "approved" || status === "done" ? new Date().toISOString() : null,
      processed ? actor : null,
      processed ? new Date().toISOString() : null,
      opts.guestWhatsapp ?? null,
      opts.createdAt ?? new Date().toISOString(),
    ],
  );
  return refund.rows[0].id;
}

test("AC-ORD-7: FIFO ascendente, solo solicitudes activas y una fila por ítem", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const order = await seedOrderWithItem(c);
    const first = await seedRefund(c, order, { createdAt: at(0), amountBob: "10.00" });
    const second = await seedRefund(c, await seedOrderWithItem(c), { createdAt: at(1) });
    const third = await seedRefund(c, await seedOrderWithItem(c), { createdAt: at(2) });
    // Terminales: no entran en ninguna sección.
    await seedRefund(c, await seedOrderWithItem(c), {
      status: "done",
      createdAt: at(3),
      actorId: admin.userId,
    });
    await seedRefund(c, await seedOrderWithItem(c), {
      status: "rejected",
      createdAt: at(4),
      actorId: admin.userId,
    });

    const result = await listRefundQueue(depsFor(c, admin), { status: "requested", limit: 50 });
    assert.equal(result.ok, true);
    if (!result.ok) return;
    const mine = new Set([first, second, third]);
    const ordered = result.data.items.map((item) => item.refundId).filter((id) => mine.has(id));
    assert.deepEqual(ordered, [first, second, third]);
    assert.ok(result.data.items.every((item) => item.itemTitle === "Gift Card"));
    assert.ok(result.data.total >= 3);

    const approved = await listRefundQueue(depsFor(c, admin), { status: "approved", limit: 50 });
    assert.equal(approved.ok, true);
    if (approved.ok) {
      assert.ok(approved.data.items.every((item) => item.destination === "original_method"));
    }
  });
});

test("AC-ORD-7: dos solicitudes de ítems distintos del mismo pedido ⇒ dos filas con monto por línea", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const order = await seedOrderWithItem(c);
    const itemTwo = await c.query<{ id: string }>(
      `INSERT INTO order_items (
         order_id, variant_id, product_title, variant_name, fulfillment_type,
         quantity, list_price, unit_price, line_total, fulfillment_status
       ) SELECT $1, variant_id, 'Segundo ítem', 'v', 'own_stock', 1, 20, 20, 20, 'awaiting_manual'
         FROM order_items WHERE id = $2 RETURNING id`,
      [order.orderId, order.itemId],
    );
    const a = await seedRefund(c, order, { amountBob: "69.60", createdAt: at(10) });
    const b = await c.query<{ id: string }>(
      `INSERT INTO refunds (order_id, payment_id, order_item_id, amount_bob, amount_usd, destination, status, created_at)
       VALUES ($1, $2, $3, 139.20, 20, 'wallet', 'requested', '${at(11)}') RETURNING id`,
      [order.orderId, order.paymentId, itemTwo.rows[0].id],
    );
    const bId = b.rows[0].id;

    const result = await listRefundQueue(depsFor(c, admin), { status: "requested", limit: 50 });
    assert.equal(result.ok, true);
    if (!result.ok) return;
    const mine = result.data.items.filter((item) => item.refundId === a || item.refundId === bId);
    assert.equal(mine.length, 2);
    assert.equal(mine[0].amountBob, "69.60");
    assert.equal(mine[1].amountBob, "139.20");
    assert.equal(mine[1].amountUsd, "20.00");
  });
});

test("AC-ORD-7/16: filtros, búsqueda, etiquetas y WhatsApp del invitado", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const registered = await seedOrderWithItem(c, { userId: randomUUID(), fullName: "Ana Pérez" });
    const guestOrder = await seedOrderWithItem(c, { guestWhatsapp: "+59170000001" });
    const anonymized = await seedOrderWithItem(c, { userId: randomUUID(), anonymized: true });
    const walletRefund = await seedRefund(c, registered, { createdAt: at(20) });
    const guestRefund = await seedRefund(c, guestOrder, {
      destination: "original_method",
      guestWhatsapp: "+59170000001",
      createdAt: at(21),
    });
    const anonRefund = await seedRefund(c, anonymized, { createdAt: at(22) });

    const byDestination = await listRefundQueue(depsFor(c, admin), {
      status: "requested",
      destination: "original_method",
      limit: 50,
    });
    assert.equal(byDestination.ok, true);
    if (byDestination.ok) {
      const ids = byDestination.data.items.map((item) => item.refundId);
      assert.ok(ids.includes(guestRefund));
      assert.ok(!ids.includes(walletRefund));
    }

    const all = await listRefundQueue(depsFor(c, admin), { status: "requested", limit: 50 });
    assert.equal(all.ok, true);
    if (!all.ok) return;
    const byId = new Map(all.data.items.map((item) => [item.refundId, item]));
    assert.equal(byId.get(walletRefund)?.clientLabel, "Ana Pérez");
    assert.equal(byId.get(walletRefund)?.clientRegistered, true);
    assert.equal(byId.get(walletRefund)?.guestWhatsapp, null);
    assert.equal(byId.get(guestRefund)?.clientLabel, "Invitado");
    assert.equal(byId.get(guestRefund)?.clientRegistered, false);
    assert.equal(byId.get(guestRefund)?.guestWhatsapp, "+59170000001");
    assert.match(byId.get(anonRefund)?.clientEmail ?? "", /^u•+@test\.local$/);
    assert.equal(byId.get(guestRefund)?.itemDelivered, true);

    const orderCode = await c.query<{ public_code: string }>(
      `SELECT public_code FROM orders WHERE id = $1`,
      [guestOrder.orderId],
    );
    const byCode = await listRefundQueue(depsFor(c, admin), {
      status: "requested",
      search: orderCode.rows[0].public_code,
      limit: 50,
    });
    assert.equal(byCode.ok, true);
    if (byCode.ok) assert.equal(byCode.data.items.length, 1);
  });
});

test("AC-ORD-7: keyset sin repetir filas entre páginas", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const ids: string[] = [];
    for (const day of ["01", "02", "03"]) {
      ids.push(
        await seedRefund(c, await seedOrderWithItem(c), {
          createdAt: at(30 + Number(day)),
        }),
      );
    }
    const mine = new Set(ids);
    const seen: string[] = [];
    const seenIds = new Set<string>();
    let cursor: string | undefined;
    for (let page = 0; page < 60; page += 1) {
      const result = await listRefundQueue(depsFor(c, admin), { status: "requested", limit: 2, cursor });
      assert.equal(result.ok, true);
      if (!result.ok) return;
      for (const item of result.data.items) {
        assert.ok(!seenIds.has(item.refundId), "una fila no puede repetirse entre páginas");
        seenIds.add(item.refundId);
        if (mine.has(item.refundId)) seen.push(item.refundId);
      }
      cursor = result.data.nextCursor ?? undefined;
      if (!cursor) break;
    }
    assert.deepEqual(seen, ids);
  });
});

test("AC-ORD-12/16: sin sesión 401, customer 403 y sin WhatsApp en DTOs de pedido", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const anonymous = await listRefundQueue(depsFor(c, null), { status: "requested" });
    assert.equal(anonymous.ok, false);
    if (!anonymous.ok) assert.equal(anonymous.error.code, UNAUTHENTICATED);

    const customer: SessionDTO = { userId: randomUUID(), role: "customer" };
    const forbidden = await listRefundQueue(depsFor(c, customer), { status: "requested" });
    assert.equal(forbidden.ok, false);
    if (!forbidden.ok) assert.equal(forbidden.error.code, FORBIDDEN);
  });

  // Estático: el WhatsApp del invitado vive solo en la cola, nunca en pedidos.
  const ordersDto = readFileSync(new URL("../../src/features/admin/application/list-orders.ts", import.meta.url), "utf8");
  const orderDetailDto = readFileSync(new URL("../../src/features/admin/application/get-order.ts", import.meta.url), "utf8");
  assert.doesNotMatch(ordersDto, /guestWhatsapp|guest_whatsapp/);
  assert.doesNotMatch(orderDetailDto, /guestWhatsapp|guest_whatsapp/);

  // Estático: Admin no ENVÍA correo ni escribe la outbox (eso es de Pagos).
  const adminDir = new URL("../../src/features/admin/", import.meta.url);
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx")) files.push(path);
    }
  };
  walk(adminDir.pathname);
  // Sin comentarios: los comentarios del allowlist nombran las columnas prohibidas.
  const strip = (source: string) =>
    source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
  const sources = files.map((file) => strip(readFileSync(file, "utf8")));
  assert.ok(sources.every((source) => !/TransactionalEmail|refund-notification/.test(source)));
  // Excepción acotada de `specs/pagos-config-admin` (tabla de conflictos): Admin
  // solo encola el aviso de seguridad `seguridad.payment_config_changed` en la
  // misma TX que muta la configuración de pagos; el resto sigue sin escribir jobs.
  const paymentOutboxWriter = "data/payment-config-repository.ts";
  const nonPaymentOutboxSources = files
    .filter((file) => !file.endsWith(`/features/admin/${paymentOutboxWriter}`))
    .map((file) => strip(readFileSync(file, "utf8")));
  assert.ok(
    nonPaymentOutboxSources.every(
      (source) => !/INSERT\s+INTO\s+jobs/i.test(source),
    ),
  );
  // D13 prohíbe LEER/mostrar contenido; AC-INV-5 manda ESCRIBIR `payload_enc` en
  // la importación de stock (U3). El único módulo que nombra la columna es el
  // writer de stock-units; cualquier otro módulo que la nombre es una fuga.
  const stockWriter = "data/stock-units.ts";
  const readPaths = files
    .filter((file) => !file.endsWith(`/features/admin/${stockWriter}`))
    .map((file) => strip(readFileSync(file, "utf8")));
  assert.ok(readPaths.every((source) => !/content_enc|payload_enc/.test(source)));
  const writerSource = readFileSync(new URL(`../../src/features/admin/${stockWriter}`, import.meta.url), "utf8");
  assert.match(writerSource, /INSERT INTO stock_units/, "el writer de U3 inserta con la columna cifrada");
});
