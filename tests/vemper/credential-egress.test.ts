/**
 * Egreso de credenciales del webhook de Vemper (`secretos-en-reposo`).
 * Sección pura de la Unidad 1: redacción con allowlist (AC-RED-1) y digest de
 * los bytes exactos verificados por HMAC (AC-HASH-1). Los casos con BD real
 * los agregan las unidades de integración sobre este mismo archivo.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { redactVemperWebhookPayload } from "../../src/features/vemper/domain/webhook-redaction.ts";
import { digestWebhookBody } from "../../src/lib/db/webhook-body.ts";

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
