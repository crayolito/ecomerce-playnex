/**
 * Central One + Hexz (S3/S4/S5/S8): normalización, firma canónica, webhooks,
 * idempotencia webhook/polling, 409 price_changed y pedido mixto con atención.
 */
import assert from "node:assert/strict";
import { createHash, createHmac, randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { after, test } from "node:test";
import { withTestTransaction } from "../../scripts/pg-test-harness.mjs";

import {
  normalizeCentralOneBalance,
  normalizeCentralOneCatalog,
  normalizeCentralOneOrder,
} from "../../src/features/vemper/domain/centralone-shape.ts";
import {
  extractHexzCodes,
  normalizeHexzCatalog,
  normalizeHexzOrder,
} from "../../src/features/vemper/domain/hexz-shape.ts";
import {
  buildHexzCanonicalString,
  computeHexzSignature,
  hexzAuthHeaders,
} from "../../src/features/vemper/domain/hexz-signature.ts";
import {
  computeTimestampedWebhookSignature,
  verifyTimestampedWebhookSignature,
} from "../../src/features/vemper/domain/provider-webhook-signature.ts";
import {
  pickOrderLine,
  stableFailureCode,
  terminalFailureCodeFor,
} from "../../src/features/vemper/domain/provider-order-decision.ts";
import { createCentralOneClient } from "../../src/features/vemper/adapters/centralone/http-centralone-client.ts";
import { createHexzClient } from "../../src/features/vemper/adapters/hexz/http-hexz-client.ts";
import { POST as centraloneWebhook } from "../../src/app/api/webhooks/centralone/route.ts";
import { POST as hexzWebhook } from "../../src/app/api/webhooks/hexz/route.ts";
import { getIntentById } from "../../src/features/vemper/data/provider-orders.ts";
import { createProviderOrder } from "../../src/features/vemper/application/create-provider-order.ts";
import { handleProviderWebhook } from "../../src/features/vemper/application/handle-provider-webhook.ts";
import { reconcileProviderOrder } from "../../src/features/vemper/application/reconcile-provider-order.ts";
import { failProviderDelivery } from "../../src/features/entrega/application/fail-provider-delivery.ts";
import { hexzWork, type ProviderOrderWorkMethods } from "../../src/features/vemper/ports/work-client.ts";
import type { ProviderCall } from "../../src/features/vemper/domain/error-classification.ts";
import {
  KEYRING,
  PROVIDER,
  cleanupSeed,
  closePool,
  dbAdapter,
  getPool,
  hasDb,
  seedIntent,
  withKeyring,
} from "./fixtures/credential-egress.ts";

after(async () => {
  await closePool();
});

function ok(body: unknown): ProviderCall<unknown> {
  return { ok: true, status: 200, body };
}

function fakeProvider(input: { create?: ProviderCall<unknown>; get?: unknown; codes?: unknown }): ProviderOrderWorkMethods {
  return {
    createOrder: async () => input.create ?? ok({}),
    getOrder: async () => ok(input.get ?? {}),
    getOrderCodes: async () => ok(input.codes ?? { order: { items: [] } }),
  };
}

function completedHexzOrder(externalOrderId: string, code: string) {
  return {
    order: {
      id: externalOrderId,
      reference_code: externalOrderId,
      status: "completed",
      items: [
        {
          id: `line-${externalOrderId}`,
          product_id: "prod-1",
          status: "completed",
          quantity: 1,
          delivered_count: 1,
          codes: [{ code }],
        },
      ],
    },
  };
}

test("S3: normalizadores Central One y Hexz conservan target_schema, stock y categorías", () => {
  const central = normalizeCentralOneCatalog({
    items: [
      {
        product_id: "co-1",
        display_name: "Recarga A",
        reseller_price: "1.9",
        in_stock: true,
        available_stock: null,
        category: "juegos",
        target_schema: [
          { key: "player_id", label: "ID de jugador", required: true, type: "text" },
          {
            key: "region",
            label: "Región",
            required: false,
            type: "select",
            options: [
              { value: "latam", label: "LATAM" },
              { value: "us", label: "US" },
            ],
          },
        ],
      },
      {
        product_id: "co-2",
        name: "Agotado",
        reseller_price: "2",
        in_stock: false,
        available_stock: 0,
      },
      {
        product_id: "co-3",
        display_name: "1000 EUR",
        product_family_name: "Airbnb",
        region: "IE",
        reseller_price: "1165.1419",
        in_stock: true,
        available_stock: 10,
        category: "gift_card",
      },
      {
        product_id: "co-4",
        display_name: "Free Fire (BR) · 110 Diamonds",
        product_family_name: "Free Fire",
        region: "BR",
        reseller_price: "0.7277",
        in_stock: true,
        available_stock: 10,
        category: "gaming_topup",
      },
    ],
  });
  assert.equal(central.items.length, 4);
  assert.equal(central.items[2]!.title, "Airbnb (IE) · 1000 EUR");
  assert.equal(central.items[3]!.title, "Free Fire (BR) · 110 Diamonds");
  const first = central.items[0]!;
  assert.equal(first.cost, "1.9000");
  assert.equal(first.stock, null);
  assert.equal(first.isActive, true);
  assert.equal(first.imageUrl, null);
  assert.deepEqual(first.categoryExternalIds, ["juegos"]);
  assert.equal((first.additionalFields.region as { type: string }).type, "select");
  assert.deepEqual((first.additionalFields.region as { options: unknown[] }).options, [
    { value: "latam", label: "LATAM" },
    { value: "us", label: "US" },
  ]);
  assert.equal(central.items[1]!.isActive, false);
  assert.deepEqual(normalizeCentralOneBalance({ available_balance: "12.50", balance: "1" }), {
    balance: 12.5,
  });

  const hexzCatalog = normalizeHexzCatalog({
    items: [
      {
        product_id: "hz-1",
        name: "Gift Card",
        price: "3.25",
        in_stock: true,
        available_stock: 4,
        section: "giftcards",
        family_kind: "steam",
        logo_url: "https://cdn.example/logo.png",
      },
      {
        product_id: "hz-2",
        name: "Tinder Tinder Plus 6 months",
        price: "35.33",
        in_stock: true,
        available_stock: null,
        section: "gift_card",
        family_kind: "card",
        region: "AD",
      },
    ],
    pagination: { next_cursor: "next-1" },
  });
  assert.equal(hexzCatalog.nextCursor, "next-1");
  assert.equal(hexzCatalog.items[0]!.cost, "3.2500");
  assert.equal(hexzCatalog.items[0]!.imageUrl, "https://cdn.example/logo.png");
  assert.deepEqual(hexzCatalog.items[0]!.categoryExternalIds, ["giftcards", "steam"]);
  assert.equal(hexzCatalog.items[1]!.title, "Tinder Tinder Plus 6 months (AD)");
});

test("S4/S5: órdenes normalizadas y decisión estable de fallos/atención", () => {
  const central = normalizeCentralOneOrder({
    order: {
      id: "co-ord-1",
      status: "completed",
      items: [{ id: "l1", product_id: "co-1", status: "completed", delivered_count: 1, codes: [{ code: "CO-CODE" }] }],
    },
  });
  assert.equal(central.id, "co-ord-1");
  assert.equal(central.items[0]!.deliveredCount, 1);
  assert.deepEqual(central.items[0]!.codes, ["CO-CODE"]);

  const hexz = normalizeHexzOrder({
    order: {
      id: "hz-ord-1",
      status: "processing",
      lines: [
        {
          id: "line-1",
          product_id: "hz-1",
          status: "processing",
          price_confirmation: { status: "pending" },
        },
      ],
      codes: [],
    },
  });
  assert.equal(hexz.priceConfirmationRequired, true);
  assert.equal(hexz.actionRequiredReason, "price_changed");
  assert.equal(pickOrderLine(hexz, { externalPriceId: "hz-1" })?.catalogItemId, "hz-1");
  assert.deepEqual(extractHexzCodes({ order: { items: [{ codes: [{ code: "HZ-CODE" }] }] } }), [
    "HZ-CODE",
  ]);
  assert.equal(stableFailureCode("price_changed", 409), "price_changed");
  assert.equal(terminalFailureCodeFor(hexz, hexz.items[0]!), null);
  assert.equal(
    terminalFailureCodeFor(
      normalizeHexzOrder({ order: { id: "x", status: "failed", failure: { code: "out_of_stock" } } }),
      null,
    ),
    "out_of_stock",
  );
});

test("S2/S4: firma canónica Hexz, auth y payloads create de ambos adapters", async () => {
  const rawBody = JSON.stringify({ items: [] });
  const url = "https://distribution.hexzrecargas.com/api/v1/orders?limit=2";
  const timestamp = "1700000000";
  const nonce = "nonce-1";
  const bodyHash = createHash("sha256").update(rawBody, "utf8").digest("hex");
  const canonical = `${timestamp}\n${nonce}\nPOST\n/api/v1/orders?limit=2\n${bodyHash}`;
  assert.equal(
    buildHexzCanonicalString({
      timestamp,
      nonce,
      method: "POST",
      pathAndQuery: "/api/v1/orders?limit=2",
      rawBody,
    }),
    canonical,
  );
  const expected = createHmac("sha256", "secret").update(canonical, "utf8").digest("hex");
  const headers = hexzAuthHeaders({
    keyId: "hxd_live_key",
    secret: "secret",
    method: "POST",
    url,
    rawBody,
    nowMs: 1_700_000_000_000,
    nonce,
  });
  assert.equal(headers["X-Hexz-Signature"], expected);
  assert.equal(headers["X-Hexz-Timestamp"], timestamp);
  assert.equal(headers["X-Hexz-Key"], "hxd_live_key");
  assert.equal(headers["X-Hexz-Nonce"], nonce);

  const centralCalls: Array<{ url: string; init: RequestInit }> = [];
  const central = createCentralOneClient({
    config: { baseUrl: "https://portal.example/api/v1", apiKey: "co-secret", timeoutMs: 1000 },
    sleep: async () => undefined,
    fetchImpl: async (target, init) => {
      centralCalls.push({ url: target, init });
      return new Response(JSON.stringify({ order: { id: "co-1", status: "completed" } }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    },
  });
  const centralResult = await central.createOrder({
    idempotencyKey: "idem-central-1234",
    items: [
      {
        catalogItemId: "co-1",
        quantity: 1,
        targetPayload: { player_id: "p-1" },
        expectedUnitPrice: "2.5000",
      },
    ],
    note: "playnex:item-1",
    correlationId: "corr-co",
  });
  assert.equal(centralResult.ok, true);
  assert.equal(centralCalls.length, 1);
  assert.equal(centralCalls[0]!.url, "https://portal.example/api/v1/orders");
  const centralHeaders = centralCalls[0]!.init.headers as Record<string, string>;
  assert.equal(centralHeaders.Authorization, "Bearer co-secret");
  assert.equal(centralHeaders["Idempotency-Key"], "idem-central-1234");
  const centralBody = JSON.parse(String(centralCalls[0]!.init.body)) as {
    items: Array<{ expected_unit_price: number; target_payload: Record<string, unknown> }>;
  };
  assert.equal(centralBody.items[0]!.expected_unit_price, 2.5);
  assert.deepEqual(centralBody.items[0]!.target_payload, { player_id: "p-1" });

  const hexzCalls: Array<{ url: string; init: RequestInit }> = [];
  const hexzClient = createHexzClient({
    config: {
      baseUrl: "https://distribution.example/api/v1",
      apiKey: "hxd_live_dummy",
      keyId: "hxd_live_key",
      secret: "hexz-secret",
      timeoutMs: 1000,
    },
    sleep: async () => undefined,
    now: () => 1_700_000_000_000,
    fetchImpl: async (target, init) => {
      hexzCalls.push({ url: target, init });
      return new Response(JSON.stringify({ order: { id: "hz-1", status: "completed" } }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    },
  });
  const hexzResult = await hexzClient.createOrder({
    idempotencyKey: "idem-hexz-1234",
    items: [{ catalogItemId: "hz-1", quantity: 1, expectedUnitPrice: "2.5000" }],
    correlationId: "corr-hz",
  });
  assert.equal(hexzResult.ok, true);
  assert.equal(hexzCalls.length, 1);
  const hexzHeaders = hexzCalls[0]!.init.headers as Record<string, string>;
  assert.equal(hexzHeaders["X-Hexz-Key"], "hxd_live_key");
  assert.equal(hexzHeaders["Idempotency-Key"], "idem-hexz-1234");
  const hexzRaw = String(hexzCalls[0]!.init.body);
  const hexzSig = computeHexzSignature({
    secret: "hexz-secret",
    timestamp: hexzHeaders["X-Hexz-Timestamp"]!,
    nonce: hexzHeaders["X-Hexz-Nonce"]!,
    method: "POST",
    pathAndQuery: "/api/v1/orders",
    rawBody: hexzRaw,
  });
  assert.equal(hexzHeaders["X-Hexz-Signature"], hexzSig);
  const hexzBody = JSON.parse(hexzRaw) as { items: Array<{ max_unit_price: string }> };
  assert.equal(hexzBody.items[0]!.max_unit_price, "2.5000");
});

test("S5: firma de webhook con timestamp válido, inválido y expirado", () => {
  const now = 1_700_000_000_000;
  const timestamp = String(Math.floor(now / 1000));
  const rawBody = JSON.stringify({ event: "order.delivered", event_id: "evt-1" });
  const signature = computeTimestampedWebhookSignature("hook-secret", timestamp, rawBody);
  assert.deepEqual(
    verifyTimestampedWebhookSignature({
      rawBody,
      secret: "hook-secret",
      signatureHeader: signature,
      timestampHeader: timestamp,
      nowMs: now,
    }),
    { ok: true },
  );
  assert.deepEqual(
    verifyTimestampedWebhookSignature({
      rawBody,
      secret: "wrong",
      signatureHeader: signature,
      timestampHeader: timestamp,
      nowMs: now,
    }),
    { ok: false, reason: "signature_mismatch" },
  );
  assert.deepEqual(
    verifyTimestampedWebhookSignature({
      rawBody,
      secret: "hook-secret",
      signatureHeader: signature,
      timestampHeader: String(Math.floor(now / 1000) - 301),
      nowMs: now,
    }),
    { ok: false, reason: "timestamp_out_of_window" },
  );
});

test("S1/S5: rutas nuevas rechazan firma inválida sin BD y Vemper ya no existe", async () => {
  assert.equal(existsSync("src/app/api/webhooks/vemper/route.ts"), false);
  const ui = readFileSync("src/features/admin/components/admin-orders-table.tsx", "utf8");
  assert.match(ui, /Central One/);
  assert.match(ui, /Hexz Recargas/);
  assert.doesNotMatch(ui, /Vemper/i);

  const previousCentral = process.env.CENTRALONE_WEBHOOK_SECRET;
  const previousHexz = process.env.HEXZ_WEBHOOK_SECRET;
  process.env.CENTRALONE_WEBHOOK_SECRET = "central-hook";
  process.env.HEXZ_WEBHOOK_SECRET = "hexz-hook";
  try {
    const now = String(Math.floor(Date.now() / 1000));
    const bad = `sha256=${"0".repeat(64)}`;
    const co = await centraloneWebhook(
      new Request("https://shop.example/api/webhooks/centralone", {
        method: "POST",
        body: "{}",
        headers: {
          "content-type": "application/json",
          "x-centralone-signature": bad,
          "x-centralone-timestamp": now,
        },
      }),
    );
    assert.equal(co.status, 401);
    assert.equal(((await co.json()) as { code: string }).code, "WEBHOOK_UNAUTHORIZED");

    const hz = await hexzWebhook(
      new Request("https://shop.example/api/webhooks/hexz", {
        method: "POST",
        body: "{}",
        headers: {
          "content-type": "application/json",
          "x-hexz-signature": bad,
          "x-hexz-timestamp": now,
        },
      }),
    );
    assert.equal(hz.status, 401);
    assert.equal(((await hz.json()) as { code: string }).code, "WEBHOOK_UNAUTHORIZED");
  } finally {
    if (previousCentral === undefined) delete process.env.CENTRALONE_WEBHOOK_SECRET;
    else process.env.CENTRALONE_WEBHOOK_SECRET = previousCentral;
    if (previousHexz === undefined) delete process.env.HEXZ_WEBHOOK_SECRET;
    else process.env.HEXZ_WEBHOOK_SECRET = previousHexz;
  }
});

test("S4: 409 price_changed marca ítem fallido y pedido needs_attention sin tocar billetera", { skip: !hasDb }, async () => {
  await withTestTransaction(await getPool(), async (c) => {
    const externalOrderId = `ext-${randomUUID()}`;
    const seed = await seedIntent(c, externalOrderId);
    await c.query(
      `INSERT INTO provider_accounts
         (provider, display_name, enabled, cost_currency, balance_amount, low_balance_threshold)
       VALUES ($1, 'Hexz', true, 'USD', '100', NULL)
       ON CONFLICT (provider) DO UPDATE
         SET enabled = true, balance_amount = '100', low_balance_threshold = NULL`,
      [PROVIDER],
    );
    await c.query(
      `UPDATE provider_orders SET status = 'pending', external_order_id = NULL WHERE id = $1`,
      [seed.providerOrderId],
    );
    const result = await createProviderOrder(
      {
        db: c,
        client: hexzWork(
          fakeProvider({
            create: { ok: false, kind: "business", status: 409, detail: "price_changed", retryAfterMs: null },
          }),
        ),
        provider: PROVIDER,
        correlationId: "price-changed",
        now: () => Date.now(),
      },
      { orderItemId: seed.orderItemId },
    );
    assert.equal(result.outcome, "failed");
    assert.equal(result.reason, "price_changed");
    const intent = await c.query<{ status: string; last_error: string | null }>(
      `SELECT status, last_error FROM provider_orders WHERE id = $1`,
      [seed.providerOrderId],
    );
    assert.equal(intent.rows[0]!.status, "failed");
    assert.equal(intent.rows[0]!.last_error, "price_changed");
    const item = await c.query<{ fulfillment_status: string; failure_reason: string | null }>(
      `SELECT fulfillment_status, failure_reason FROM order_items WHERE id = $1`,
      [seed.orderItemId],
    );
    assert.equal(item.rows[0]!.fulfillment_status, "failed");
    assert.equal(item.rows[0]!.failure_reason, "price_changed");
    const order = await c.query<{ status: string; needs_attention: boolean }>(
      `SELECT status, needs_attention FROM orders WHERE id = $1`,
      [seed.orderId],
    );
    assert.equal(order.rows[0]!.status, "fulfilling");
    assert.equal(order.rows[0]!.needs_attention, true);
    const ledger = await c.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM wallet_ledger WHERE order_id = $1`,
      [seed.orderId],
    );
    assert.equal(ledger.rows[0]!.n, "0");
  });
});

test("S4: pedido mixto de 5 ítems con 1 fallido conserva los otros 4 y pide atención", { skip: !hasDb }, async () => {
  await withTestTransaction(await getPool(), async (c) => {
    const seed = await seedIntent(c, `ext-${randomUUID()}`);
    const extraItemIds: string[] = [];
    for (let i = 0; i < 4; i += 1) {
      const itemId = randomUUID();
      await c.query(
        `INSERT INTO order_items
           (id, order_id, variant_id, product_title, variant_name, fulfillment_type,
            quantity, list_price, unit_price, line_total, fulfillment_status)
         VALUES ($1, $2, $3, 'Producto', 'Variante', 'provider_code', 1, 10, 10, 10, 'pending')`,
        [itemId, seed.orderId, seed.variantId],
      );
      await c.query(
        `INSERT INTO provider_orders
           (id, order_item_id, provider, status, idempotency_key, external_order_id, retry_count)
         VALUES ($1, $2, $3, 'unknown', $4, $5, 1)`,
        [randomUUID(), itemId, PROVIDER, `${itemId}-1`, `ext-${itemId}`],
      );
      extraItemIds.push(itemId);
    }

    const failed = await failProviderDelivery(c, {
      providerOrderId: seed.providerOrderId,
      reason: "price_changed",
      status: "failed",
    });
    assert.equal(failed.kind, "failed");

    const order = await c.query<{ status: string; needs_attention: boolean }>(
      `SELECT status, needs_attention FROM orders WHERE id = $1`,
      [seed.orderId],
    );
    assert.equal(order.rows[0]!.status, "fulfilling");
    assert.equal(order.rows[0]!.needs_attention, true);
    const failedItem = await c.query<{ fulfillment_status: string; failure_reason: string | null }>(
      `SELECT fulfillment_status, failure_reason FROM order_items WHERE id = $1`,
      [seed.orderItemId],
    );
    assert.equal(failedItem.rows[0]!.fulfillment_status, "failed");
    assert.equal(failedItem.rows[0]!.failure_reason, "price_changed");
    const others = await c.query<{ fulfillment_status: string }>(
      `SELECT fulfillment_status FROM order_items WHERE id = ANY($1::uuid[])`,
      [extraItemIds],
    );
    assert.equal(others.rows.length, 4);
    assert.ok(others.rows.every((row) => row.fulfillment_status === "pending"));
    const ledger = await c.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM wallet_ledger WHERE order_id = $1`,
      [seed.orderId],
    );
    assert.equal(ledger.rows[0]!.n, "0");
  });
});

test("S5: reentrega del mismo webhook es idempotente y no duplica entrega", { skip: !hasDb }, async () => {
  await withTestTransaction(await getPool(), async (c) => {
    const code = `HZ-${randomUUID()}`;
    const externalOrderId = `ext-${randomUUID()}`;
    const eventId = `evt-${randomUUID()}`;
    const seed = await seedIntent(c, externalOrderId);
    let getOrderCalls = 0;
    const client = hexzWork({
      createOrder: async () => ok({}),
      getOrder: async () => {
        getOrderCalls += 1;
        return ok(completedHexzOrder(externalOrderId, code));
      },
      getOrderCodes: async () => ok({ order: { items: [{ codes: [{ code }] }] } }),
    });
    const rawBody = JSON.stringify({
      event: "order.completed",
      event_id: eventId,
      order: { id: externalOrderId, status: "completed" },
    });
    const deps = {
      db: dbAdapter(c),
      client,
      correlationId: "idem-webhook",
      now: () => Date.now(),
    };
    const first = await withKeyring(KEYRING, () =>
      handleProviderWebhook(deps, { provider: "hexz", rawBody, eventIdHeader: eventId }),
    );
    const second = await withKeyring(KEYRING, () =>
      handleProviderWebhook(deps, { provider: "hexz", rawBody, eventIdHeader: eventId }),
    );
    assert.equal(first.outcome, "stored");
    assert.equal(first.reconcile, "delivered");
    assert.equal(second.outcome, "duplicate");
    assert.equal(getOrderCalls, 1);
    const deliveries = await c.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM deliveries WHERE order_item_id = $1`,
      [seed.orderItemId],
    );
    assert.equal(deliveries.rows[0]!.n, "1");
  });
});

test("S5: webhook y polling concurrentes no duplican la entrega", { skip: !hasDb }, async () => {
  const pool = await getPool();
  const code = `HZ-${randomUUID()}`;
  const externalOrderId = `ext-${randomUUID()}`;
  const eventId = `evt-${randomUUID()}`;
  const seed = await seedIntent(pool as unknown as Parameters<typeof seedIntent>[0], externalOrderId);
  try {
    await withKeyring(KEYRING, async () => {
      const client = hexzWork({
        createOrder: async () => ok({}),
        getOrder: async () => {
          await new Promise((resolve) => setTimeout(resolve, 20));
          return ok(completedHexzOrder(externalOrderId, code));
        },
        getOrderCodes: async () => ok({ order: { items: [{ codes: [{ code }] }] } }),
      });
      const intent = await getIntentById(pool, seed.providerOrderId);
      assert.ok(intent);
      const rawBody = JSON.stringify({
        event: "order.completed",
        event_id: eventId,
        order: { id: externalOrderId, status: "completed" },
      });
      const [webhook, poll] = await Promise.all([
        handleProviderWebhook(
          { db: pool, pool, client, correlationId: "concurrent-webhook", now: () => Date.now() },
          { provider: "hexz", rawBody, eventIdHeader: eventId },
        ),
        reconcileProviderOrder(
          { db: pool, pool, client, provider: PROVIDER, correlationId: "concurrent-poll", now: () => Date.now() },
          { intent },
        ),
      ]);
      assert.equal(webhook.outcome, "stored");
      assert.ok(["delivered", "noop", "skipped"].includes(String(webhook.reconcile)));
      assert.ok(["delivered", "noop", "skipped"].includes(poll.outcome));
      const deliveries = await pool.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM deliveries WHERE order_item_id = $1`,
        [seed.orderItemId],
      );
      assert.equal(deliveries.rows[0]!.n, "1");
      const item = await pool.query<{ fulfillment_status: string }>(
        `SELECT fulfillment_status FROM order_items WHERE id = $1`,
        [seed.orderItemId],
      );
      assert.equal(item.rows[0]!.fulfillment_status, "delivered");
      const intentRow = await pool.query<{ status: string }>(
        `SELECT status FROM provider_orders WHERE id = $1`,
        [seed.providerOrderId],
      );
      assert.equal(intentRow.rows[0]!.status, "completed");
    });
  } finally {
    await cleanupSeed(pool, seed, eventId);
  }
});
