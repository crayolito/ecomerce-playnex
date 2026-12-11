import assert from "node:assert/strict";
import { test } from "node:test";
import {
  decideFulfillmentAction,
  httpIdempotencyKey,
  IDEMPOTENCY_SKEW_MS,
  nextRetryAt,
  nextRetryDelayMs,
  RECONCILE_MAX_PAGES,
  shouldKeepScanning,
} from "../../src/features/vemper/domain/reconcile-window.ts";

const NOW = Date.parse("2026-12-10T18:00:00.000Z");
const at = (msAgo: number) => new Date(NOW - msAgo).toISOString();

test("ventana NULL o primer intento → crear", () => {
  assert.equal(
    decideFulfillmentAction({ windowSeconds: null, previousAttemptAt: at(3_600_000), nowMs: NOW }),
    "create",
  );
  assert.equal(
    decideFulfillmentAction({ windowSeconds: 600, previousAttemptAt: null, nowMs: NOW }),
    "create",
  );
  assert.equal(decideFulfillmentAction({ windowSeconds: 0, previousAttemptAt: at(1), nowMs: NOW }), "create");
});

test("dentro de la ventana → reintentar con la clave del intent", () => {
  assert.equal(
    decideFulfillmentAction({ windowSeconds: 600, previousAttemptAt: at(60_000), nowMs: NOW }),
    "retry_with_intent_key",
  );
});

test("ventana vencida o en el borde → reconciliar primero", () => {
  assert.equal(
    decideFulfillmentAction({ windowSeconds: 600, previousAttemptAt: at(600_000), nowMs: NOW }),
    "reconcile_first",
  );
  const edge = 600_000 - IDEMPOTENCY_SKEW_MS;
  assert.equal(
    decideFulfillmentAction({ windowSeconds: 600, previousAttemptAt: at(edge), nowMs: NOW }),
    "reconcile_first",
  );
  assert.equal(
    decideFulfillmentAction({ windowSeconds: 600, previousAttemptAt: at(edge - 1), nowMs: NOW }),
    "retry_with_intent_key",
  );
});

test("fecha ilegible o reloj invertido → reconciliar (nunca crear a ciegas)", () => {
  assert.equal(
    decideFulfillmentAction({ windowSeconds: 600, previousAttemptAt: "no-es-fecha", nowMs: NOW }),
    "reconcile_first",
  );
  assert.equal(
    decideFulfillmentAction({ windowSeconds: 600, previousAttemptAt: at(-120_000), nowMs: NOW }),
    "reconcile_first",
  );
});

test("clave HTTP: la del intent en create; derivada por intento al reconciliar", () => {
  assert.equal(httpIdempotencyKey("item-1-1", "create", NOW), "item-1-1");
  assert.equal(httpIdempotencyKey("item-1-1", "retry_with_intent_key", NOW), `item-1-1@${NOW}`);
  assert.equal(httpIdempotencyKey("item-1-1", "reconcile_first", NOW), `item-1-1@${NOW}`);
});

test("backoff: 1,2,5,10,30,60,120 y tope en 120", () => {
  const minutes = [0, 1, 2, 3, 4, 5, 6, 7, 99].map((n) => nextRetryDelayMs(n) / 60_000);
  assert.deepEqual(minutes, [1, 2, 5, 10, 30, 60, 120, 120, 120]);
});

test("nextRetryAt: sin jitter es exacto y siempre futuro", () => {
  const next = nextRetryAt(NOW, 0, 0);
  assert.equal(next.getTime(), NOW + 60_000);
  const jittered = nextRetryAt(NOW, 2, 0.2, () => 1);
  assert.equal(jittered.getTime(), NOW + Math.round(5 * 60_000 * 1.2));
});

test("scan de reconciliación: corta por tope de páginas, vacío o última página", () => {
  assert.equal(shouldKeepScanning({ page: 1, itemCount: 200, perPage: 200, total: 805 }), true);
  assert.equal(shouldKeepScanning({ page: RECONCILE_MAX_PAGES, itemCount: 200, perPage: 200, total: 9999 }), false);
  assert.equal(shouldKeepScanning({ page: 1, itemCount: 0, perPage: 200, total: 0 }), false);
  assert.equal(shouldKeepScanning({ page: 5, itemCount: 200, perPage: 200, total: 805 }), false);
  assert.equal(shouldKeepScanning({ page: 1, itemCount: 3, perPage: 200, total: null }), false);
});
