/**
 * Unidad 5 de `secretos-en-reposo` — AC-AUD-1: `audit_log` no guarda el
 * centinela ni las llaves de contenido cifrado.
 *
 * Cubre los dos caminos que la spec nombra: `insertProviderAudit` (webhook
 * `failed`) y la mutación admin (`runAdminMutation` de importación y anulación
 * de stock). Camino real: caso de uso + BD efímera; el keyring es efímero.
 *
 * El barrido vive en `tests/support/sentinel-sweep.ts` (única fuente, T5.3).
 * `bytea` queda fuera del barrido: `stock_units.payload_enc` se verifica
 * cifrado y descifrado con el keyring.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import type { PoolClient } from "pg";
import { withTestTransaction } from "../../scripts/pg-test-harness.mjs";

import { sweepSentinels } from "../support/sentinel-sweep.ts";
import {
  KEYRING,
  closePool,
  dbAdapter,
  getPool,
  hasDb,
  seedIntent,
  withKeyring,
} from "./fixtures/credential-egress.ts";
import type { AdminDeps } from "../../src/features/admin/data/admin-mutation.ts";
import type { SessionDTO } from "../../src/lib/session/types.ts";
import { hexzWork } from "../../src/features/vemper/ports/work-client.ts";
import type { ProviderCall } from "../../src/features/vemper/domain/error-classification.ts";

const { handleProviderWebhook } = await import(
  "../../src/features/vemper/application/handle-provider-webhook.ts"
);
const { importStock } = await import("../../src/features/admin/application/import-stock.ts");
const { voidStockUnit } = await import("../../src/features/admin/application/void-stock-unit.ts");
const { decryptUnitPayload } = await import("../../src/features/admin/infra/crypto.ts");

after(async () => {
  await closePool();
});

const ok = (body: unknown): ProviderCall<unknown> => ({ ok: true, status: 200, body });

/** `runAdminMutation` hace BEGIN/COMMIT: dentro del test se traduce a savepoints. */
function savepointPool(c: PoolClient): AdminDeps["pool"] {
  const wrapper = {
    query: (text: string, params?: unknown[]) => {
      if (text === "BEGIN") return c.query("SAVEPOINT audit");
      if (text === "COMMIT") return c.query("RELEASE SAVEPOINT audit");
      if (text === "ROLLBACK") return c.query("ROLLBACK TO SAVEPOINT audit");
      return c.query(text, params);
    },
    release: () => {},
  };
  return {
    connect: async () => wrapper,
    query: (text: string, params?: unknown[]) => c.query(text, params),
  } as unknown as AdminDeps["pool"];
}

function adminDeps(c: PoolClient, session: SessionDTO): AdminDeps {
  return {
    getSession: async () => session,
    getIp: async () => "203.0.113.20",
    pool: savepointPool(c),
    invalidate: () => {},
    securitySink: () => {},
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

async function seedOwnStockVariant(c: PoolClient): Promise<string> {
  const product = await c.query<{ id: string }>(
    `INSERT INTO products (title, slug, status) VALUES ($1, $2, 'active') RETURNING id::text AS id`,
    [`Producto ${randomUUID().slice(0, 8)}`, `p-${randomUUID()}`],
  );
  const variant = await c.query<{ id: string }>(
    `INSERT INTO product_variants (product_id, name, fulfillment_type, price_mode, list_price)
     VALUES ($1::uuid, $2, 'own_stock', 'fixed', 10) RETURNING id::text AS id`,
    [product.rows[0].id, `Variante ${randomUUID().slice(0, 6)}`],
  );
  return variant.rows[0].id;
}

test("T5.2 AC-AUD-1: webhook failed + importación/anulación admin no dejan sentinels en audit_log", { skip: !hasDb }, async () => {
  await withTestTransaction(await getPool(), async (c) => {
    const orderSentinel = `GIFT-AUD-${randomUUID()}`;
    const pinSentinel = `PIN-AUD-${randomUUID()}`;
    const errorSentinel = `PROV-AUD-${randomUUID()}`;
    const contentSentinel = `GIFT-STOCK-${randomUUID()}`;

    // (1) `insertProviderAudit` por webhook `failed`: el centinela viaja en el
    //     cuerpo del aviso y en la respuesta del proveedor, nunca debe llegar a
    //     `audit_log` ni a `webhook_events`.
    const externalOrderId = `aud-webhook-${randomUUID()}`;
    const seed = await seedIntent(c, externalOrderId);
    const eventId = `evt-${randomUUID()}`;
    const failedBody = JSON.stringify({
      event: "order.failed",
      event_id: eventId,
      order: {
        id: externalOrderId,
        status: "failed",
        error_message: errorSentinel,
        gift_cards: [{ code: orderSentinel, pin: pinSentinel, value: "1.00", currency: "USD" }],
      },
    });
    const client = hexzWork({
      createOrder: async () => ok({}),
      getOrder: async () =>
        ok({
          order: {
            id: externalOrderId,
            status: "failed",
            failure: { code: "provider_failed" },
            error_message: errorSentinel,
            gift_cards: [{ code: orderSentinel, pin: pinSentinel }],
          },
        }),
      getOrderCodes: async () => ok({ order: { id: externalOrderId, items: [] } }),
    });
    const webhookResult = await withKeyring(KEYRING, () =>
      handleProviderWebhook(
        { db: dbAdapter(c), client, correlationId: "aud-webhook" },
        { provider: "hexz", rawBody: failedBody, eventIdHeader: eventId },
      ),
    );
    assert.equal(webhookResult.outcome, "stored");
    assert.equal(webhookResult.orderStatus, "failed");
    assert.equal(webhookResult.reconcile, "failed");

    // (2) Mutación admin: el centinela es el CONTENIDO importado (se cifra en
    //     `stock_units.payload_enc`). El motivo de anulación es metadato de
    //     operador, no contenido: el sentinel no se pone ahí.
    const admin = await seedAdmin(c);
    const variantId = await seedOwnStockVariant(c);
    const importResult = await withKeyring(KEYRING, () =>
      importStock(adminDeps(c, admin), {
        variantId,
        text: `Usuario,Clave\nana,${contentSentinel}\n`,
        filename: "aud.csv",
      }),
    );
    assert.equal(importResult.ok, true);
    if (!importResult.ok) return;

    const unit = await c.query<{ id: string; payload_enc: Buffer }>(
      `SELECT id::text AS id, payload_enc FROM stock_units WHERE variant_id = $1::uuid`,
      [variantId],
    );
    assert.equal(unit.rows.length, 1);
    const unitId = unit.rows[0].id;

    const voidResult = await withKeyring(KEYRING, () =>
      voidStockUnit(adminDeps(c, admin), { unitId, reason: "duplicado en lote" }),
    );
    assert.equal(voidResult.ok, true);

    // (a) Barrido transversal: ningún sentinel en ninguna tabla.
    assert.deepEqual(
      await sweepSentinels(c, [orderSentinel, pinSentinel, errorSentinel, contentSentinel]),
      [],
    );

    // (b) Las filas de `audit_log` de los tres caminos no tienen sentinels ni
    //     las llaves de contenido cifrado (`?|` = alguna clave top-level).
    const entityIds = [seed.providerOrderId, importResult.data.batchId, unitId];
    const audit = await c.query<{ action: string; before_text: string | null; after_text: string | null }>(
      `SELECT action, before::text AS before_text, after::text AS after_text
         FROM audit_log WHERE entity_id = ANY($1::text[])`,
      [entityIds],
    );
    const actions = audit.rows.map((row) => row.action).sort();
    assert.deepEqual(actions, [
      "provider.fulfillment.failed",
      "stock.import",
      "stock.unit.void",
    ]);
    const keyHits = await c.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM audit_log
        WHERE entity_id = ANY($1::text[])
          AND (before ?| ARRAY['content_enc', 'payload_enc', 'code', 'pin']
            OR after  ?| ARRAY['content_enc', 'payload_enc', 'code', 'pin'])`,
      [entityIds],
    );
    assert.equal(keyHits.rows[0].n, "0");
    for (const row of audit.rows) {
      const text = `${row.before_text ?? ""}${row.after_text ?? ""}`;
      for (const sentinel of [orderSentinel, pinSentinel, errorSentinel, contentSentinel]) {
        assert.equal(text.includes(sentinel), false, `${row.action} filtró un sentinel`);
      }
    }

    // Falsabilidad del contenido importado: está y solo vive cifrado.
    assert.equal(unit.rows[0].payload_enc.toString("utf8").includes(contentSentinel), false);
    const opened = await withKeyring(KEYRING, async () => decryptUnitPayload(unit.rows[0].payload_enc));
    assert.ok(opened.includes(contentSentinel));
  });
});
