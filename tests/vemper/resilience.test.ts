/**
 * Resiliencia de la cola (encargo del dev): dominio puro con reloj inyectable.
 * Segundo eje → Tiempo: cero `Date.now()` bajo test; bordes exactos.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  BREAKER_PROBE_BASE_MS,
  BREAKER_PROBE_MAX_MS,
  RESILIENCE_JITTER_RATIO,
  breakerOnFailure,
  breakerOnProbeFailure,
  breakerOnSuccess,
  breakerView,
  effectiveBatch,
  isPastMaxAge,
  nextProbeDelayMs,
} from "../../src/features/vemper/domain/resilience.ts";

const T0 = 1_700_000_000_000;

test("breaker cerrado bajo el umbral de fallos consecutivos", () => {
  const view = breakerView({ consecutiveFailures: 4, failureThreshold: 5, probeAt: null, nowMs: T0 });
  assert.deepEqual(view, { state: "closed", shouldProbe: false, consecutiveFailures: 4 });
});

test("breaker abre exactamente en el umbral y agenda la primera sonda a 1 min", () => {
  const out = breakerOnFailure({ consecutiveFailures: 4, failureThreshold: 5, nowMs: T0 });
  assert.equal(out.opened, true);
  assert.equal(out.consecutiveFailures, 5);
  assert.equal(out.nextProbeAt, new Date(T0 + BREAKER_PROBE_BASE_MS).toISOString());
});

test("fallo aislado (bajo umbral) no abre ni agenda sonda", () => {
  const out = breakerOnFailure({ consecutiveFailures: 0, failureThreshold: 5, nowMs: T0 });
  assert.equal(out.opened, false);
  assert.equal(out.nextProbeAt, null);
  assert.equal(out.consecutiveFailures, 1);
});

test("abierto sin sonda agendada espera; no manda trabajo ni sondas", () => {
  const view = breakerView({ consecutiveFailures: 5, failureThreshold: 5, probeAt: null, nowMs: T0 });
  assert.equal(view.state, "open_waiting_probe");
  assert.equal(view.shouldProbe, false);
});

test("la sonda está vencida ⇒ probe_due (una petición)", () => {
  const view = breakerView({
    consecutiveFailures: 5,
    failureThreshold: 5,
    probeAt: new Date(T0 - 1).toISOString(),
    nowMs: T0,
  });
  assert.equal(view.state, "probe_due");
  assert.equal(view.shouldProbe, true);
});

test("la sonda futura mantiene el breaker abierto sin trabajo", () => {
  const view = breakerView({
    consecutiveFailures: 5,
    failureThreshold: 5,
    probeAt: new Date(T0 + 60_000).toISOString(),
    nowMs: T0,
  });
  assert.equal(view.state, "open_waiting_probe");
  assert.equal(view.shouldProbe, false);
});

test("fecha de sonda ilegible: no se dispara por accidente (falla cerrado)", () => {
  const view = breakerView({
    consecutiveFailures: 5,
    failureThreshold: 5,
    probeAt: "no-es-una-fecha",
    nowMs: T0,
  });
  assert.equal(view.state, "open_waiting_probe");
  assert.equal(view.shouldProbe, false);
});

test("sonda exitosa cierra: contador a cero y sin próxima sonda", () => {
  const out = breakerOnSuccess();
  assert.deepEqual(out, { consecutiveFailures: 0, probeAt: null, probeCount: 0 });
});

test("delay de sonda duplica: 1→2→4→8→15 min (tope)", () => {
  assert.equal(nextProbeDelayMs(0), 60_000);
  assert.equal(nextProbeDelayMs(1), 120_000);
  assert.equal(nextProbeDelayMs(2), 240_000);
  assert.equal(nextProbeDelayMs(3), 480_000);
  assert.equal(nextProbeDelayMs(9), BREAKER_PROBE_MAX_MS);
  assert.equal(nextProbeDelayMs(16), BREAKER_PROBE_MAX_MS);
});

test("sonda fallida reagenda con backoff duplicado y mantiene el contador", () => {
  const out = breakerOnProbeFailure({ consecutiveFailures: 5, probeCount: 2, nowMs: T0 });
  assert.equal(out.probeCount, 3);
  assert.equal(out.consecutiveFailures, 5);
  assert.equal(out.nextProbeAt, new Date(T0 + 480_000).toISOString());
});

test("edad máxima: borde exacto 24 h sobre el último intento", () => {
  const updatedAt = new Date(T0).toISOString();
  const maxAge = 1440;
  assert.equal(isPastMaxAge({ updatedAt, maxAgeMinutes: maxAge, nowMs: T0 + 24 * 3600_000 - 1 }), false);
  assert.equal(isPastMaxAge({ updatedAt, maxAgeMinutes: maxAge, nowMs: T0 + 24 * 3600_000 }), true);
});

test("edad máxima: fecha ilegible o ausente NO corta (fail-open en la edad)", () => {
  assert.equal(isPastMaxAge({ updatedAt: null, maxAgeMinutes: 1440, nowMs: T0 }), false);
  assert.equal(isPastMaxAge({ updatedAt: "junk", maxAgeMinutes: 1440, nowMs: T0 }), false);
});

test("lote efectivo respeta el ritmo por minuto cuando está configurado", () => {
  assert.equal(effectiveBatch({ requested: 50, maxPerMinute: null }), 50);
  assert.equal(effectiveBatch({ requested: 50, maxPerMinute: 20 }), 20);
  assert.equal(effectiveBatch({ requested: 5, maxPerMinute: 20 }), 5);
  // 0 es imposible en BD (CHECK > 0); el clamp a 1 es defensa en profundidad.
  assert.equal(effectiveBatch({ requested: 50, maxPerMinute: 0 }), 1);
});

test("el jitter de resiliencia es ±20 % (contrato con nextRetryAt)", () => {
  assert.equal(RESILIENCE_JITTER_RATIO, 0.2);
});
