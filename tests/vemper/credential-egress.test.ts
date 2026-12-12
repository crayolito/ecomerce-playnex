/**
 * Egreso de credenciales del webhook de Vemper (`secretos-en-reposo`).
 * Sección pura de la Unidad 1: redacción con allowlist (AC-RED-1) y digest de
 * los bytes exactos verificados por HMAC (AC-HASH-1). Unidad 4: el webhook
 * persiste hash y resumen, nunca el cuerpo (AC-CENT-1b, AC-RED-1, AC-HASH-1) y
 * el fallo cerrado sin keyring (AC-KEY-1 parte 1).
 *
 * T4.1 se caracterizó PRIMERO contra el código viejo (cuerpo crudo + payload,
 * sin hash) y quedó VERDE antes de tocar `storeEvent`; abajo vive el assert
 * reescrito al contrato nuevo (cambió por spec, no se relajó).
 */
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { withTestTransaction } from "../../scripts/pg-test-harness.mjs";

import { redactVemperWebhookPayload } from "../../src/features/vemper/domain/webhook-redaction.ts";
import { digestWebhookBody } from "../../src/lib/db/webhook-body.ts";
import {
  KEYRING,
  VEMPER,
  closePool,
  dbAdapter,
  getPool,
  hasDb,
  seedIntent,
  withKeyring,
} from "./fixtures/credential-egress.ts";

const { handleVemperWebhook } = await import(
  "../../src/features/vemper/application/handle-webhook.ts"
);

after(async () => {
  await closePool();
});

const GIFT_CODE = "GIFT-CENT-puro-0001";
const GIFT_PIN = "PIN-CENT-puro-0001";

function fullPayload(): Record<string, unknown> {
  return {
    id: "evt_vemper_1",
    external_order_id: "order-ext-1",
    order_id: "4f7c2f5a-3c1e-4b8e-9a2d-0e6f1b2c3d4e",
    status: "completed",
    total_amount: "150.00",
    error_message: "tarjeta rechazada",
    gift_cards: [
      {
        code: GIFT_CODE,
        pin: GIFT_PIN,
        serial_number: "SN-0001",
        value: "50.00",
        currency: "BOB",
      },
    ],
  };
}

test("redacción: allowlist cerrada con gift_cards_count; sin error_message ni tarjetas", () => {
  const redacted = redactVemperWebhookPayload(fullPayload());

  assert.deepEqual(Object.keys(redacted).sort(), [
    "external_order_id",
    "gift_cards_count",
    "id",
    "order_id",
    "status",
    "total_amount",
  ]);
  assert.equal(redacted.id, "evt_vemper_1");
  assert.equal(redacted.external_order_id, "order-ext-1");
  assert.equal(redacted.order_id, "4f7c2f5a-3c1e-4b8e-9a2d-0e6f1b2c3d4e");
  assert.equal(redacted.status, "completed");
  assert.equal(redacted.total_amount, "150.00");
  assert.equal(redacted.gift_cards_count, 1);
  assert.equal("error_message" in redacted, false);

  const json = JSON.stringify(redacted);
  assert.equal(json.includes(GIFT_CODE), false);
  assert.equal(json.includes(GIFT_PIN), false);
  assert.equal(json.includes("SN-0001"), false);
});

test("redacción: payload sin gift_cards ⇒ gift_cards_count 0", () => {
  const payload = fullPayload();
  delete payload.gift_cards;

  const redacted = redactVemperWebhookPayload(payload);

  assert.equal(redacted.gift_cards_count, 0);
});

test("redacción: gift_cards que no es array ⇒ gift_cards_count 0 y sin contenido", () => {
  const payload = fullPayload();
  payload.gift_cards = { code: GIFT_CODE, pin: GIFT_PIN };

  const redacted = redactVemperWebhookPayload(payload);

  assert.equal(redacted.gift_cards_count, 0);
  const json = JSON.stringify(redacted);
  assert.equal(json.includes(GIFT_CODE), false);
  assert.equal(json.includes(GIFT_PIN), false);
});

test("redacción: solo escalares string/number de la allowlist se copian", () => {
  const redacted = redactVemperWebhookPayload({
    id: 123,
    external_order_id: null,
    order_id: { nested: "no se copia" },
    status: "completed",
    total_amount: false,
  });

  assert.deepEqual(redacted, {
    id: 123,
    status: "completed",
    gift_cards_count: 0,
  });
});

test("digest: mismo JSON semántico con distinto espaciado ⇒ hashes distintos", () => {
  const compact = '{"status":"completed","id":1}';
  const spaced = '{ "status": "completed", "id": 1 }';

  const a = digestWebhookBody(compact);
  const b = digestWebhookBody(spaced);

  assert.notEqual(a.sha256.toString("hex"), b.sha256.toString("hex"));
  assert.equal(a.sha256.length, 32);
  assert.equal(b.sha256.length, 32);
});

test("digest: bytes UTF-8 exactos (multibyte ≠ .length)", () => {
  const rawBody = '{"note":"ñandú 🎁"}';

  const digest = digestWebhookBody(rawBody);

  assert.equal(digest.bytes, Buffer.byteLength(rawBody, "utf8"));
  assert.notEqual(digest.bytes, rawBody.length);
});

test("digest: mismo string ⇒ hash y bytes estables", () => {
  const rawBody = '{"id":"abc"}';

  const first = digestWebhookBody(rawBody);
  const second = digestWebhookBody(rawBody);

  assert.equal(first.sha256.toString("hex"), second.sha256.toString("hex"));
  assert.equal(first.bytes, second.bytes);
});

test("T4.3/T4.4/T4.5: persiste hash y resumen del body, nunca el cuerpo", { skip: !hasDb }, async () => {
  await withTestTransaction(await getPool(), async (c) => {
    const externalOrderId = `cent-char-${randomUUID()}`;
    await seedIntent(c, externalOrderId);
    // Espaciado no canónico a propósito: el hash debe salir de los bytes
    // exactos recibidos, no de `JSON.stringify(JSON.parse(body))` (AC-HASH-1).
    const body = `{\n  "order_id": "${externalOrderId}",\n  "status": "completed",\n  "total_amount": "10.00",\n  "gift_cards": [{ "code": "GIFT-CHAR-1", "pin": "PIN-CHAR-1", "value": "10.00", "currency": "USD" }]\n}`;
    const db = dbAdapter(c);
    const eventId = `${externalOrderId}:order.completed`;

    const first = await withKeyring(KEYRING, () =>
      handleVemperWebhook({ db, correlationId: "cent-char-1" }, { rawBody: body }),
    );
    assert.equal(first.outcome, "stored");
    assert.ok(first.deliveryId);

    const row = await c.query<{
      raw_body: string | null;
      payload: unknown;
      body_sha256: Buffer | null;
      body_bytes: number | null;
      body_redacted: Record<string, unknown> | null;
    }>(
      `SELECT raw_body, payload, body_sha256, body_bytes, body_redacted
         FROM webhook_events WHERE source = $1 AND event_id = $2`,
      [VEMPER, eventId],
    );
    assert.equal(row.rows.length, 1);
    const stored = row.rows[0];
    // Ni el texto crudo ni el payload re-serializado se persisten.
    assert.equal(stored.raw_body, null);
    assert.equal(stored.payload, null);

    const digest = digestWebhookBody(body);
    assert.ok(stored.body_sha256);
    assert.equal(stored.body_sha256.equals(digest.sha256), true);
    assert.equal(stored.body_bytes, digest.bytes);
    const canonicalHash = createHash("sha256")
      .update(JSON.stringify(JSON.parse(body)), "utf8")
      .digest();
    assert.equal(stored.body_sha256.equals(canonicalHash), false);

    // AC-RED-1: solo la allowlist + conteo; sin gift_cards ni error_message.
    assert.deepEqual(stored.body_redacted, {
      order_id: externalOrderId,
      status: "completed",
      total_amount: "10.00",
      gift_cards_count: 1,
    });
    const redactedJson = JSON.stringify(stored.body_redacted);
    assert.equal(redactedJson.includes("GIFT-CHAR-1"), false);
    assert.equal(redactedJson.includes("PIN-CHAR-1"), false);

    // Dedup por (source, event_id): no duplica la fila ni la entrega.
    const second = await withKeyring(KEYRING, () =>
      handleVemperWebhook({ db, correlationId: "cent-char-2" }, { rawBody: body }),
    );
    assert.equal(second.outcome, "duplicate");
    const count = await c.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM webhook_events WHERE source = $1 AND event_id = $2`,
      [VEMPER, eventId],
    );
    assert.equal(count.rows[0].n, "1");
  });
});
