/**
 * Unidad 4 — sección de seguridad del egreso de credenciales: centinela
 * transversal (AC-CENT-1/2), recovery del keyring (AC-KEY-1) y concurrencia
 * (AC-CONC-1) sobre BD real.
 *
 * Los helpers viven en `fixtures/credential-egress.ts`: el contrato de
 * persistencia y esta sección comparten semilla, keyring y barrido.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { withTestTransaction } from "../../scripts/pg-test-harness.mjs";

import { digestWebhookBody } from "../../src/lib/db/webhook-body.ts";
import { CONFIG_MISSING } from "../../src/lib/errors/codes.ts";
import { BusinessError } from "../../src/lib/errors/problem.ts";
import {
  KEYRING,
  VEMPER,
  cleanupSeed,
  closePool,
  completedBody,
  dbAdapter,
  getPool,
  hasDb,
  seedIntent,
  sweepSentinels,
  withConsoleSpy,
  withKeyring,
  type SeededIntent,
} from "./fixtures/credential-egress.ts";

const { handleVemperWebhook } = await import(
  "../../src/features/vemper/application/handle-webhook.ts"
);
const { openContent } = await import("../../src/features/entrega/infra/keyring.ts");

after(async () => {
  await closePool();
});

test("T4.2 caracterización: sin keyring falla cerrado y no entrega", { skip: !hasDb }, async () => {
  await withTestTransaction(await getPool(), async (c) => {
    const externalOrderId = `cent-nokey-${randomUUID()}`;
    const { orderItemId } = await seedIntent(c, externalOrderId);
    const body = completedBody(externalOrderId, "GIFT-NOKEY-1", "PIN-NOKEY-1");
    const db = dbAdapter(c);

    // El caso de uso lanza CONFIG_MISSING; el route lo traduce a 500 con
    // `internalFailure` (no hay un 4xx que el proveedor no reintente).
    await assert.rejects(
      () =>
        withKeyring(undefined, () =>
          handleVemperWebhook({ db, correlationId: "cent-nokey" }, { rawBody: body }),
        ),
      (err: unknown) => err instanceof BusinessError && err.code === CONFIG_MISSING,
    );

    const deliveries = await c.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM deliveries WHERE order_item_id = $1`,
      [orderItemId],
    );
    assert.equal(deliveries.rows[0].n, "0");

    const event = await c.query<{ processed_at: Date | null }>(
      `SELECT processed_at FROM webhook_events WHERE source = $1 AND event_id = $2`,
      [VEMPER, `${externalOrderId}:order.completed`],
    );
    assert.equal(event.rows.length, 1);
    assert.equal(event.rows[0].processed_at, null);
  });
});

test("T4.6 AC-CENT-1/2: centinela ausente de todas las tablas y de los logs", { skip: !hasDb }, async () => {
  await withTestTransaction(await getPool(), async (c) => {
    const externalOrderId = `cent-sweep-${randomUUID()}`;
    const { orderItemId } = await seedIntent(c, externalOrderId);
    const code = `GIFT-CENT-${randomUUID()}`;
    const pin = `PIN-CENT-${randomUUID()}`;
    const body = completedBody(externalOrderId, code, pin);
    const db = dbAdapter(c);

    const { out: result, lines } = await withConsoleSpy(() =>
      withKeyring(KEYRING, () =>
        handleVemperWebhook({ db, correlationId: "cent-sweep" }, { rawBody: body }),
      ),
    );
    assert.equal(result.outcome, "stored");
    assert.ok(result.deliveryId);

    // (a) Barrido dinámico de toda columna text/varchar/json/jsonb de public.
    assert.deepEqual(await sweepSentinels(c, [code, pin]), []);

    // (b) Único lugar en claro: `content_enc` descifrado con la API REAL de
    // entrega (`openContent`, la misma que abre el contenido en producción).
    const delivered = await c.query<{ content_enc: Buffer }>(
      `SELECT content_enc FROM deliveries WHERE order_item_id = $1`,
      [orderItemId],
    );
    assert.equal(delivered.rows.length, 1);
    const blob = delivered.rows[0].content_enc;
    assert.equal(blob.toString("utf8").includes(code), false);
    const opened = await withKeyring(KEYRING, async () => openContent(blob));
    const clear = JSON.stringify(opened.value);
    assert.ok(clear.includes(code));
    assert.ok(clear.includes(pin));

    // (c) Ninguna línea de log de la app durante la request.
    assert.equal(lines.some((line) => line.includes(code) || line.includes(pin)), false);

    // (d) AC-CENT-2: JSON inválido con el centinela ⇒ solo hash/bytes.
    const invalidBody = `{"gift_cards":[{"code":"${code}","pin":"${pin}"}`;
    const { out: invalidResult, lines: invalidLines } = await withConsoleSpy(() =>
      handleVemperWebhook({ db, correlationId: "cent-invalid" }, { rawBody: invalidBody }),
    );
    assert.equal(invalidResult.outcome, "ignored");

    const invalidDigest = digestWebhookBody(invalidBody);
    const events = await c.query<{
      processing_error: string | null;
      body_bytes: number | null;
    }>(
      // Contrato final (0018): `raw_body`/`payload` no existen. AC-CENT-2 se
      // cumple por el esquema: el texto inválido no tiene columna donde vivir;
      // solo quedan hash (usado en el WHERE) y bytes.
      `SELECT processing_error, body_bytes
         FROM webhook_events WHERE source = $1 AND body_sha256 = $2`,
      [VEMPER, invalidDigest.sha256],
    );
    assert.equal(events.rows.length, 1);
    assert.equal(events.rows[0].processing_error, "json_invalid");
    assert.equal(events.rows[0].body_bytes, invalidDigest.bytes);

    assert.deepEqual(await sweepSentinels(c, [code, pin]), []);
    assert.equal(invalidLines.some((line) => line.includes(code) || line.includes(pin)), false);
  });
});

test("T4.7 AC-KEY-1: sin llave no entrega; con la llave el reintento entrega una vez", { skip: !hasDb }, async () => {
  await withTestTransaction(await getPool(), async (c) => {
    const externalOrderId = `cent-key-${randomUUID()}`;
    const { orderItemId } = await seedIntent(c, externalOrderId);
    const body = completedBody(
      externalOrderId,
      `GIFT-KEY-${randomUUID()}`,
      `PIN-KEY-${randomUUID()}`,
    );
    const db = dbAdapter(c);
    const eventId = `${externalOrderId}:order.completed`;

    await assert.rejects(
      () =>
        withKeyring(undefined, () =>
          handleVemperWebhook({ db, correlationId: "cent-key-1" }, { rawBody: body }),
        ),
      (err: unknown) => err instanceof BusinessError && err.code === CONFIG_MISSING,
    );
    const afterFailure = await c.query<{
      body_sha256: Buffer | null;
      processed_at: Date | null;
    }>(
      // 0018 dropeó `raw_body`; el evento fallido solo conserva hash (sin
      // cuerpo) y sigue pendiente para el reintento.
      `SELECT body_sha256, processed_at
         FROM webhook_events WHERE source = $1 AND event_id = $2`,
      [VEMPER, eventId],
    );
    assert.equal(afterFailure.rows.length, 1);
    assert.ok(afterFailure.rows[0].body_sha256);
    assert.equal(afterFailure.rows[0].processed_at, null);

    const delivered = await withKeyring(KEYRING, () =>
      handleVemperWebhook({ db, correlationId: "cent-key-2" }, { rawBody: body }),
    );
    assert.equal(delivered.outcome, "stored");
    assert.ok(delivered.deliveryId);

    // Mismo POST otra vez: dedup, sin segunda entrega.
    const again = await withKeyring(KEYRING, () =>
      handleVemperWebhook({ db, correlationId: "cent-key-3" }, { rawBody: body }),
    );
    assert.equal(again.outcome, "duplicate");

    const deliveries = await c.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM deliveries WHERE order_item_id = $1`,
      [orderItemId],
    );
    assert.equal(deliveries.rows[0].n, "1");
    const events = await c.query<{ n: string; processed_at: Date | null }>(
      `SELECT count(*)::text AS n, min(processed_at) AS processed_at
         FROM webhook_events WHERE source = $1 AND event_id = $2`,
      [VEMPER, eventId],
    );
    assert.equal(events.rows[0].n, "1");
    assert.ok(events.rows[0].processed_at);
  });
});

test("T4.8 AC-CONC-1: dos POST simultáneos ⇒ un evento y una entrega", { skip: !hasDb }, async () => {
  const pool = await getPool();
  const externalOrderId = `cent-conc-${randomUUID()}`;
  const eventId = `${externalOrderId}:order.completed`;
  const admin = await pool.connect();
  let seed: SeededIntent | null = null;
  try {
    // Datos COMMITEADOS: dos conexiones reales tienen que verlos (sin mocks,
    // sin la TX de test que las aislaría).
    await admin.query("BEGIN");
    seed = await seedIntent(admin, externalOrderId);
    await admin.query("COMMIT");
  } catch (err) {
    await admin.query("ROLLBACK");
    throw err;
  } finally {
    admin.release();
  }

  try {
    const body = completedBody(
      externalOrderId,
      `GIFT-CONC-${randomUUID()}`,
      `PIN-CONC-${randomUUID()}`,
    );
    const run = () =>
      withKeyring(KEYRING, () =>
        handleVemperWebhook({ db: pool, correlationId: `cent-conc-${randomUUID()}` }, { rawBody: body }),
      );
    const results = await Promise.all([run(), run()]);
    for (const result of results) {
      assert.ok(result.outcome === "stored" || result.outcome === "duplicate");
    }

    const events = await pool.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM webhook_events WHERE source = $1 AND event_id = $2`,
      [VEMPER, eventId],
    );
    assert.equal(events.rows[0].n, "1");

    const seeded = seed;
    assert.ok(seeded);
    const deliveries = await pool.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM deliveries WHERE order_item_id = $1`,
      [seeded.orderItemId],
    );
    assert.equal(deliveries.rows[0].n, "1");
  } finally {
    if (seed) await cleanupSeed(pool, seed, eventId);
  }
});
