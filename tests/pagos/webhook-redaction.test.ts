/**
 * U6 — qué persiste `handleBinancePayWebhook` en `webhook_events` (AC-CENT-3)
 * y qué resumen se le entrega a `confirmPayment` para `payments.raw_confirmation`.
 *
 * Este archivo empezó como CARACTERIZACIÓN del estado previo (T6.1: `raw_body` y
 * `payload` recibían el mismo POST y `body_sha256` era NULL). Con el cambio se
 * reescribió al contrato nuevo EN EL MISMO COMMIT porque el contrato cambió por
 * spec (`specs/secretos-en-reposo/spec.md`: AC-CENT-3), no por conveniencia.
 * U9: `0018` dropea `raw_body`/`payload`, así que el assert final ya no comprueba
 * “quedaron NULL” sino que las columnas no existen en el esquema.
 *
 * HUECO DECLARADO (no silencioso): el flujo completo hasta `confirmPayment` no
 * se ejercita acá porque (a) la Query Order sale por `fetch` dentro de
 * `createBinancePayClient`, que el caso de uso construye sin inyección, y
 * cambiarlo exige tocar la firma pública (fuera de scope); y (b) el match de
 * monto compara `amount_expected::text` de un `numeric(20,8)` (8 decimales)
 * contra un parser que acepta ≤ 2, así que un pago real no alcanza la rama de
 * confirmación sin un cambio de código que esta unidad no puede hacer. Por eso:
 * se cubre el `INSERT` real (BD efímera, sin mocks) y la función pura de
 * redacción que produce el valor de `raw_confirmation`. El test de integración
 * de la confirmación de pago Binance sigue declarado como deuda (design §13).
 */
import assert from "node:assert/strict";
import { createHash, createSign, generateKeyPairSync, randomUUID } from "node:crypto";
import { after, test } from "node:test";
import type { Pool } from "pg";
import {
  ensureSchemaOnce,
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
  withTestTransaction,
} from "../../scripts/pg-test-harness.mjs";
import { sweepSentinels } from "../support/sentinel-sweep.ts";

import {
  handleBinancePayWebhook,
  redactBinanceWebhookPayload,
} from "../../src/features/payments/lib/binance-webhook.ts";
import type { BinancePayConfig } from "../../src/features/payments/lib/binance-config.ts";

const hasDb = isHappyPathAvailable();

let pool: Pool | null = null;

after(async () => {
  if (pool) await pool.end();
});

async function testPool(): Promise<Pool> {
  if (!pool) {
    const url = resolveTestDatabaseUrl();
    assert.ok(url);
    ensureSchemaOnce(url);
    pool = await openHarnessPool(url);
  }
  return pool;
}

/**
 * La firma del webhook es la única pieza que el caso de uso lee antes del
 * `INSERT`; el resto de credenciales no se usa si no hay pago que matchee.
 */
function webhookConfig(): { config: BinancePayConfig; sign: (rawBody: string) => string } {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const pemPriv = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  const pemPub = publicKey.export({ type: "spki", format: "pem" }).toString();
  return {
    config: {
      apiKey: "test-key",
      apiSecret: "test-secret",
      merchantId: "test-merchant",
      webhookPublicKey: pemPub,
      baseUrl: "http://127.0.0.1:1",
    },
    sign: (rawBody: string) => {
      const signer = createSign("RSA-SHA256");
      signer.update(rawBody);
      signer.end();
      return signer.sign(pemPriv).toString("base64");
    },
  };
}

/** Espía stdout/stderr durante la request: el webhook no debe loguear el body. */
async function withConsoleSpy<T>(fn: () => Promise<T>): Promise<{ out: T; lines: string[] }> {
  const lines: string[] = [];
  const originals = { log: console.log, warn: console.warn, error: console.error };
  const spy = (...args: unknown[]) => {
    lines.push(
      args
        .map((arg) => {
          if (typeof arg === "string") return arg;
          try {
            return JSON.stringify(arg) ?? String(arg);
          } catch {
            return String(arg);
          }
        })
        .join(" "),
    );
  };
  console.log = spy;
  console.warn = spy;
  console.error = spy;
  try {
    return { out: await fn(), lines };
  } finally {
    console.log = originals.log;
    console.warn = originals.warn;
    console.error = originals.error;
  }
}

test("AC-CENT-3: hash de bytes exactos, sin cuerpo y centinela ausente de tablas y logs", { skip: !hasDb }, async () => {
  const sentinel = `GIFT-CENT-${randomUUID()}`;
  const eventId = `binance-cent-${randomUUID()}`;
  // `data` viaja como string JSON (forma real del webhook Binance) y el
  // centinela va adentro: es el dato que hoy viajaba en claro en `raw_body`.
  const rawBody = JSON.stringify({
    bizType: "PAY",
    bizIdStr: eventId,
    data: JSON.stringify({
      merchantTradeNo: `mtn-${randomUUID()}`,
      note: `ñandú ${sentinel}`,
    }),
  });
  const { config, sign } = webhookConfig();
  const digest = createHash("sha256").update(Buffer.from(rawBody, "utf8")).digest();

  await withTestTransaction(await testPool(), async (c) => {
    const { out: result, lines } = await withConsoleSpy(() =>
      handleBinancePayWebhook(c, {
        rawBody,
        signatureBase64: sign(rawBody),
        config,
      }),
    );
    // Sin pago que matchee no se alcanza la pasarela: el camino hasta el
    // `INSERT` es el contrato que AC-CENT-3 fija.
    assert.equal(result.handled, false);
    assert.equal(result.paymentId, null);

    const row = await c.query<{
      body_sha256: Buffer | null;
      body_bytes: number | null;
      body_redacted: Record<string, unknown> | null;
    }>(
      `SELECT body_sha256, body_bytes, body_redacted
         FROM webhook_events
        WHERE source = 'binance_pay' AND event_id = $1`,
      [eventId],
    );
    assert.equal(row.rows.length, 1);
    const event = row.rows[0];

    // Hash de los BYTES EXACTOS recibidos (AC-HASH-1) y longitud en bytes.
    assert.equal(event.body_sha256?.toString("hex"), digest.toString("hex"));
    assert.equal(event.body_bytes, Buffer.byteLength(rawBody, "utf8"));
    // El cuerpo tiene multibyte: bytes ≠ número de caracteres.
    assert.notEqual(event.body_bytes, rawBody.length);

    // Contrato final (0018): las columnas del cuerpo ya no existen (el INSERT
    // no podría escribirlas aunque quisiera).
    const bodyColumns = await c.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM information_schema.columns
        WHERE table_name = 'webhook_events' AND column_name IN ('raw_body', 'payload')`,
    );
    assert.equal(bodyColumns.rows[0].n, "0");

    // Allowlist cerrada: exactamente 3 llaves, sin `data` ni el centinela.
    assert.deepEqual(event.body_redacted, {
      biz_type: "PAY",
      biz_id: eventId,
      data_present: true,
    });
    assert.deepEqual(Object.keys(event.body_redacted ?? {}).sort(), [
      "biz_id",
      "biz_type",
      "data_present",
    ]);

    // Centinela: ninguna columna text/varchar/json/jsonb de public (única
    // fuente del barrido: tests/support/sentinel-sweep.ts).
    assert.deepEqual(await sweepSentinels(c, [sentinel]), []);
    assert.equal(lines.some((line) => line.includes(sentinel)), false);

    // Dedup intacto tras cambiar la lista de columnas del INSERT.
    const again = await handleBinancePayWebhook(c, {
      rawBody,
      signatureBase64: sign(rawBody),
      config,
    });
    assert.equal(again.handled, true);
    const count = await c.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM webhook_events WHERE source = 'binance_pay' AND event_id = $1`,
      [eventId],
    );
    assert.equal(count.rows[0].n, "1");
  });
});

test("AC-CENT-3: la allowlist de redacción no copia `data` ni sus secretos", () => {
  const sentinel = `GIFT-CENT-${randomUUID()}`;
  const payload = {
    bizType: "PAY",
    bizIdStr: "evt-redact-1",
    bizId: "evt-redact-fallback",
    data: JSON.stringify({
      merchantTradeNo: "mtn-1",
      code: sentinel,
      pin: `PIN-CENT-${randomUUID()}`,
    }),
  };

  const redacted = redactBinanceWebhookPayload(payload);

  assert.deepEqual(redacted, {
    biz_type: "PAY",
    biz_id: "evt-redact-1",
    data_present: true,
  });
  assert.deepEqual(Object.keys(redacted).sort(), ["biz_id", "biz_type", "data_present"]);
  assert.equal(JSON.stringify(redacted).includes(sentinel), false);
  assert.equal("data" in redacted, false);

  // `biz_id` cae a `bizId` cuando no viene `bizIdStr` (misma precedencia que
  // usa el `event_id` del dedup, incluido el string vacío).
  assert.equal(redactBinanceWebhookPayload({ bizType: "PAY", bizId: "evt-2" }).biz_id, "evt-2");
  assert.equal(
    redactBinanceWebhookPayload({ bizType: "PAY", bizIdStr: "", bizId: "evt-3" }).biz_id,
    "evt-3",
  );
  assert.equal(redactBinanceWebhookPayload({ bizType: "PAY" }).biz_id, null);

  // `data_present` es señal, no contenido: sin data, vacío u objeto sin llaves
  // ⇒ false; con contenido (string u objeto) ⇒ true.
  assert.equal(redactBinanceWebhookPayload({ bizType: "PAY" }).data_present, false);
  assert.equal(redactBinanceWebhookPayload({ bizType: "PAY", data: "   " }).data_present, false);
  assert.equal(redactBinanceWebhookPayload({ bizType: "PAY", data: {} }).data_present, false);
  assert.equal(
    redactBinanceWebhookPayload({ bizType: "PAY", data: { merchantTradeNo: "mtn-1" } }).data_present,
    true,
  );
});

test("AC-CENT-3: el rawConfirmation de confirmPayment lleva el webhook redactado y `query` tal cual", () => {
  const sentinel = `GIFT-CENT-${randomUUID()}`;
  const parsed = {
    bizType: "PAY",
    bizIdStr: "evt-confirm-1",
    data: JSON.stringify({ merchantTradeNo: "mtn-1", note: sentinel }),
  };
  // Forma de la respuesta de Query Order: importes/estado, sin credenciales
  // entregables (por eso `query` se conserva sin redactar).
  const query = {
    status: "PAID",
    fiatCurrency: "USD",
    fiatAmount: "10.00",
    totalFee: "0.00",
    raw: { data: { prepayId: "pp-1", merchantTradeNo: "mtn-1", transactionId: "tx-1" } },
  };

  const rawConfirmation = { webhook: redactBinanceWebhookPayload(parsed), query };

  assert.deepEqual(rawConfirmation.webhook, {
    biz_type: "PAY",
    biz_id: "evt-confirm-1",
    data_present: true,
  });
  assert.deepEqual(rawConfirmation.query, query);
  assert.equal(JSON.stringify(rawConfirmation).includes(sentinel), false);
});
