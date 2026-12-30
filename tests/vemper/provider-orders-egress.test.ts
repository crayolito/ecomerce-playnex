/**
 * Unidad 5 de `secretos-en-reposo` — AC-ORD-1: `provider_orders` no guarda el
 * centinela ni las llaves `gift_cards`/`credentials`; `request_payload` sigue
 * NULL.
 *
 * Se ejerce el camino real (caso de uso + BD efímera) para los tres flujos que
 * la spec nombra: webhook, `create-provider-order` y `reconcile-provider-order`.
 * El proveedor es un boundary HTTP, no un repositorio: se simula el puerto
 * `WorkClient`, nunca la persistencia. Si el flujo real no escribiera lo que el
 * AC supone, el assert falla — no hay mock que tape el hueco.
 *
 * El barrido vive en `tests/support/sentinel-sweep.ts` (única fuente, T5.3).
 * `bytea` queda fuera del barrido: `deliveries.content_enc` se verifica cifrado
 * y descifrado con el keyring.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import type { PoolClient } from "pg";
import { withTestTransaction } from "../../scripts/pg-test-harness.mjs";

import { sweepSentinels } from "../support/sentinel-sweep.ts";
import {
  KEYRING,
  PROVIDER,
  closePool,
  dbAdapter,
  getPool,
  hasDb,
  seedIntent,
  withKeyring,
} from "./fixtures/credential-egress.ts";
import type { ProviderCall } from "../../src/features/vemper/domain/error-classification.ts";
import { getIntentById } from "../../src/features/vemper/data/provider-orders.ts";
import { hexzWork, type ProviderOrderWorkMethods } from "../../src/features/vemper/ports/work-client.ts";

const { handleProviderWebhook } = await import(
  "../../src/features/vemper/application/handle-provider-webhook.ts"
);
const { createProviderOrder } = await import(
  "../../src/features/vemper/application/create-provider-order.ts"
);
const { reconcileProviderOrder } = await import(
  "../../src/features/vemper/application/reconcile-provider-order.ts"
);
const { openContent } = await import("../../src/features/entrega/infra/keyring.ts");

after(async () => {
  await closePool();
});

const ok = (body: unknown): ProviderCall<unknown> => ({ ok: true, status: 200, body });

/** Puerto del proveedor: la respuesta HTTP es lo único simulado. */
function fakeProvider(input: {
  create?: unknown;
  get?: unknown;
  codes?: unknown;
}): ProviderOrderWorkMethods {
  return {
    createOrder: async () => ok(input.create ?? {}),
    getOrder: async () => ok(input.get ?? {}),
    getOrderCodes: async () => ok(input.codes ?? { order: { items: [] } }),
  };
}

/** Cuenta habilitada con saldo: el create real exige saldo conocido. */
async function seedProviderAccount(c: PoolClient): Promise<void> {
  await c.query(
    `INSERT INTO provider_accounts
       (provider, display_name, enabled, cost_currency, balance_amount, low_balance_threshold)
     VALUES ($1, 'Hexz', true, 'USD', '100', NULL)
     ON CONFLICT (provider) DO UPDATE
       SET enabled = true, balance_amount = '100', low_balance_threshold = NULL`,
    [PROVIDER],
  );
}

/**
 * AC-ORD-1 para UN flujo: barrido global, filas de `provider_orders` sin
 * sentinels ni llaves del proveedor, `request_payload` NULL y la entrega
 * cifrada como único lugar en claro (falsabilidad: el centinela SÍ entró).
 */
async function assertNoProviderEgress(
  c: PoolClient,
  input: { sentinels: string[]; orderItems: string[]; code: string },
): Promise<void> {
  // (a) Barrido de todas las columnas text/varchar/json/jsonb de `public`.
  assert.deepEqual(await sweepSentinels(c, input.sentinels), []);

  // (b) `to_jsonb` cubre TODAS las columnas de cada fila tocada, no una
  //     allowlist: si algo del proveedor se colara, el assert lo ve.
  const rows = await c.query<{ id: string; row_text: string }>(
    `SELECT id::text AS id, to_jsonb(provider_orders)::text AS row_text
       FROM provider_orders WHERE order_item_id = ANY($1::uuid[])`,
    [input.orderItems],
  );
  assert.equal(rows.rows.length, input.orderItems.length);
  for (const row of rows.rows) {
    for (const sentinel of input.sentinels) {
      assert.equal(row.row_text.includes(sentinel), false, `provider_orders ${row.id} filtra un sentinel`);
    }
    assert.equal(row.row_text.includes("gift_cards"), false);
    assert.equal(row.row_text.includes("credentials"), false);
  }

  // (c) `request_payload` sigue NULL: ninguna ruta de esta unidad la escribe.
  const payloads = await c.query<{ n: string }>(
    `SELECT count(*)::text AS n FROM provider_orders WHERE request_payload IS NOT NULL`,
  );
  assert.equal(payloads.rows[0].n, "0");

  // Falsabilidad: el código SÍ entró al flujo y solo existe cifrado en
  // `deliveries.content_enc` (bytea, fuera del barrido).
  const deliveries = await c.query<{ order_item_id: string; content_enc: Buffer }>(
    `SELECT order_item_id, content_enc FROM deliveries WHERE order_item_id = ANY($1::uuid[])`,
    [input.orderItems],
  );
  assert.equal(deliveries.rows.length, input.orderItems.length);
  for (const delivery of deliveries.rows) {
    assert.equal(delivery.content_enc.toString("utf8").includes(input.code), false);
    const opened = await withKeyring(KEYRING, async () => openContent(delivery.content_enc));
    const clear = JSON.stringify(opened.value);
    assert.ok(clear.includes(input.code), `la entrega de ${delivery.order_item_id} no trae el código`);
  }
}

function completedOrderBody(externalOrderId: string, code: string, extra: Record<string, unknown> = {}) {
  return {
    order: {
      id: externalOrderId,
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
      ...extra,
    },
  };
}

test("T5.1 AC-ORD-1 webhook: completed no deja sentinels del aviso en provider_orders", { skip: !hasDb }, async () => {
  await withTestTransaction(await getPool(), async (c) => {
    const code = `GIFT-ORD-${randomUUID()}`;
    const bodySentinel = `BODY-ORD-${randomUUID()}`;
    const pinSentinel = `PIN-ORD-${randomUUID()}`;
    const externalOrderId = `ord-webhook-${randomUUID()}`;
    const eventId = `evt-${randomUUID()}`;
    const seed = await seedIntent(c, externalOrderId);
    const rawBody = JSON.stringify({
      event: "order.completed",
      event_id: eventId,
      order: {
        id: externalOrderId,
        status: "completed",
        gift_cards: [{ code: bodySentinel, pin: pinSentinel, value: "10.00", currency: "USD" }],
      },
    });

    const result = await withKeyring(KEYRING, () =>
      handleProviderWebhook(
        {
          db: dbAdapter(c),
          client: hexzWork(
            fakeProvider({
              get: completedOrderBody(externalOrderId, code),
              codes: {
                order: {
                  id: externalOrderId,
                  items: [{ codes: [{ code }], credentials: { user: bodySentinel } }],
                },
              },
            }),
          ),
          correlationId: "ord-webhook",
        },
        { provider: "hexz", rawBody, eventIdHeader: eventId },
      ),
    );
    assert.equal(result.outcome, "stored");
    assert.equal(result.reconcile, "delivered");

    await assertNoProviderEgress(c, {
      sentinels: [bodySentinel, pinSentinel],
      orderItems: [seed.orderItemId],
      code,
    });
  });
});

test("T5.1 AC-ORD-1 create: credenciales en la respuesta del proveedor no llegan a provider_orders", { skip: !hasDb }, async () => {
  await withTestTransaction(await getPool(), async (c) => {
    const code = `GIFT-ORD-${randomUUID()}`;
    const providerCredential = `PROV-ORD-${randomUUID()}`;
    await seedProviderAccount(c);
    const externalOrderId = `ord-create-${randomUUID()}`;
    const seed = await seedIntent(c, externalOrderId);
    // El intent nace `unknown` en la semilla; el create solo reclama `pending`.
    await c.query(`UPDATE provider_orders SET status = 'pending' WHERE id = $1`, [
      seed.providerOrderId,
    ]);

    const result = await withKeyring(KEYRING, () =>
      createProviderOrder(
        {
          db: c,
          client: hexzWork(
            fakeProvider({
              create: completedOrderBody(externalOrderId, code, {
                credentials: { user: providerCredential, pass: providerCredential },
              }),
              codes: {
                order: {
                  id: externalOrderId,
                  items: [{ codes: [{ code }], credentials: { user: providerCredential } }],
                },
              },
            }),
          ),
          provider: PROVIDER,
          correlationId: "ord-create",
          now: () => Date.now(),
        },
        { orderItemId: seed.orderItemId },
      ),
    );
    assert.equal(result.outcome, "created");

    await assertNoProviderEgress(c, {
      sentinels: [code, providerCredential],
      orderItems: [seed.orderItemId],
      code,
    });
  });
});

test("T5.1 AC-ORD-1 reconcile: credenciales en la respuesta del sondeo no llegan a provider_orders", { skip: !hasDb }, async () => {
  await withTestTransaction(await getPool(), async (c) => {
    const code = `GIFT-ORD-${randomUUID()}`;
    const providerCredential = `PROV-ORD-${randomUUID()}`;
    const externalOrderId = `ord-reconcile-${randomUUID()}`;
    const seed = await seedIntent(c, externalOrderId);
    const intent = await getIntentById(c, seed.providerOrderId);
    assert.ok(intent);

    const result = await withKeyring(KEYRING, () =>
      reconcileProviderOrder(
        {
          db: c,
          client: hexzWork(
            fakeProvider({
              get: completedOrderBody(externalOrderId, code, {
                credentials: { user: providerCredential, pass: providerCredential },
              }),
              codes: {
                order: {
                  id: externalOrderId,
                  items: [{ codes: [{ code }], credentials: { user: providerCredential } }],
                },
              },
            }),
          ),
          provider: PROVIDER,
          correlationId: "ord-reconcile",
          now: () => Date.now(),
        },
        { intent },
      ),
    );
    assert.equal(result.outcome, "delivered");

    await assertNoProviderEgress(c, {
      sentinels: [code, providerCredential],
      orderItems: [seed.orderItemId],
      code,
    });
  });
});
