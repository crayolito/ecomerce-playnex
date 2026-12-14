import { test } from "node:test";
import assert from "node:assert/strict";

import {
  FOREGROUND_RESET_MS,
  INITIAL_TURNSTILE_CHALLENGE,
  initialTurnstileWidgetState,
  normalizeTurnstileToken,
  resetAfterNetworkError,
  resetAfterResponse,
  shouldResetOnForeground,
  turnstileChallengeReducer,
  turnstileWidgetReducer,
  type TurnstileWidgetState,
} from "../../src/components/turnstile/model.ts";

test("normaliza el token de Turnstile", () => {
  assert.equal(normalizeTurnstileToken("  abc  "), "abc");
  assert.equal(normalizeTurnstileToken("\n\t"), "");
});

test("estado inicial del widget según site key y entorno", () => {
  const usable = initialTurnstileWidgetState({
    siteKeyUsable: true,
    isProduction: true,
  });
  assert.equal(usable.status, "idle");
  assert.equal(usable.token, "");

  const prodUnavailable = initialTurnstileWidgetState({
    siteKeyUsable: false,
    isProduction: true,
  });
  assert.equal(prodUnavailable.status, "unavailable");

  const devInput = initialTurnstileWidgetState({
    siteKeyUsable: false,
    isProduction: false,
  });
  assert.equal(devInput.status, "dev-input");
});

test("reducer del widget: ready, success, token vacío y callbacks obsoletos", () => {
  let state: TurnstileWidgetState = initialTurnstileWidgetState({
    siteKeyUsable: true,
    isProduction: true,
  });
  state = turnstileWidgetReducer(state, {
    type: "configure",
    siteKeyUsable: true,
    isProduction: true,
  });
  assert.equal(state.status, "loading");
  assert.equal(state.generation, 1);
  assert.equal(state.instanceKey, 1);

  state = turnstileWidgetReducer(state, {
    type: "ready",
    widgetId: "w1",
    generation: state.generation,
  });
  assert.equal(state.status, "ready");
  assert.equal(state.widgetId, "w1");

  state = turnstileWidgetReducer(state, {
    type: "success",
    token: "  token-ok  ",
    widgetId: "w1",
    generation: state.generation,
  });
  assert.equal(state.status, "success");
  assert.equal(state.token, "token-ok");

  const staleGeneration = turnstileWidgetReducer(state, {
    type: "success",
    token: "token-viejo",
    widgetId: "w1",
    generation: state.generation - 1,
  });
  assert.equal(staleGeneration, state);

  const staleWidget = turnstileWidgetReducer(state, {
    type: "success",
    token: "token-viejo",
    widgetId: "otro",
    generation: state.generation,
  });
  assert.equal(staleWidget, state);

  const staleReady = turnstileWidgetReducer(state, {
    type: "ready",
    widgetId: "w2",
    generation: state.generation - 1,
  });
  assert.equal(staleReady, state);

  const emptyToken = turnstileWidgetReducer(state, {
    type: "success",
    token: "   ",
    widgetId: "w1",
    generation: state.generation,
  });
  assert.equal(emptyToken.status, "error");
  assert.equal(emptyToken.token, "");
  assert.equal(emptyToken.widgetId, null);
  assert.equal(emptyToken.generation, state.generation + 1);
});

test("reducer del widget: expired, error, timeout y load-error limpian token", () => {
  const base = initialTurnstileWidgetState({
    siteKeyUsable: true,
    isProduction: false,
  });
  let state = turnstileWidgetReducer(base, { type: "loading" });
  state = turnstileWidgetReducer(state, {
    type: "ready",
    widgetId: "w1",
    generation: state.generation,
  });
  state = turnstileWidgetReducer(state, {
    type: "success",
    token: "tok",
    widgetId: "w1",
    generation: state.generation,
  });

  const expired = turnstileWidgetReducer(state, {
    type: "expired",
    widgetId: "w1",
    generation: state.generation,
  });
  assert.equal(expired.status, "expired");
  assert.equal(expired.token, "");
  assert.equal(expired.instanceKey, state.instanceKey + 1);
  assert.equal(expired.generation, state.generation + 1);
  assert.equal(expired.widgetId, null);

  const staleExpired = turnstileWidgetReducer(state, {
    type: "expired",
    widgetId: "w1",
    generation: state.generation - 1,
  });
  assert.equal(staleExpired, state);

  const widgetError = turnstileWidgetReducer(state, {
    type: "widget-error",
    widgetId: "w1",
    generation: state.generation,
  });
  assert.equal(widgetError.status, "error");
  assert.equal(widgetError.token, "");
  assert.equal(widgetError.widgetId, null);
  assert.equal(widgetError.generation, state.generation + 1);

  const widgetTimeout = turnstileWidgetReducer(state, {
    type: "widget-timeout",
    widgetId: "w1",
    generation: state.generation,
  });
  assert.equal(widgetTimeout.status, "error");
  assert.equal(widgetTimeout.token, "");

  const staleError = turnstileWidgetReducer(state, {
    type: "widget-error",
    widgetId: "w1",
    generation: state.generation - 1,
  });
  assert.equal(staleError, state);

  const loadError = turnstileWidgetReducer(state, {
    type: "load-error",
    generation: state.generation,
  });
  assert.equal(loadError.status, "error");
  assert.equal(loadError.token, "");

  const staleLoadError = turnstileWidgetReducer(state, {
    type: "load-error",
    generation: state.generation - 1,
  });
  assert.equal(staleLoadError, state);
});

test("reducer del widget: reset, retry, clear-token, modos y configure", () => {
  let state = initialTurnstileWidgetState({
    siteKeyUsable: true,
    isProduction: true,
  });
  state = turnstileWidgetReducer(state, {
    type: "success",
    token: "tok",
    widgetId: "w1",
    generation: state.generation,
  });
  assert.equal(state.token, "tok");

  const cleared = turnstileWidgetReducer(state, { type: "clear-token" });
  assert.equal(cleared.token, "");
  assert.equal(turnstileWidgetReducer(cleared, { type: "clear-token" }), cleared);

  const reset = turnstileWidgetReducer(state, { type: "reset" });
  assert.equal(reset.status, "loading");
  assert.equal(reset.token, "");
  assert.equal(reset.instanceKey, state.instanceKey + 1);
  assert.equal(reset.generation, state.generation + 1);
  assert.equal(reset.widgetId, null);

  const retry = turnstileWidgetReducer(state, { type: "retry" });
  assert.equal(retry.status, "loading");
  assert.equal(retry.token, "");
  assert.equal(retry.instanceKey, state.instanceKey + 1);
  assert.equal(retry.generation, state.generation + 1);

  const unavailable = turnstileWidgetReducer(
    initialTurnstileWidgetState({ siteKeyUsable: false, isProduction: true }),
    { type: "reset" },
  );
  assert.equal(unavailable.status, "unavailable");
  assert.equal(unavailable.token, "");

  const devInput = turnstileWidgetReducer(
    initialTurnstileWidgetState({ siteKeyUsable: false, isProduction: false }),
    { type: "reset" },
  );
  assert.equal(devInput.status, "dev-input");
  assert.equal(devInput.token, "");

  const loading = turnstileWidgetReducer(state, { type: "loading" });
  assert.equal(loading.status, "loading");
  assert.equal(loading.widgetId, null);

  const forcedUnavailable = turnstileWidgetReducer(state, {
    type: "unavailable",
  });
  assert.equal(forcedUnavailable.status, "unavailable");
  assert.equal(forcedUnavailable.token, "");

  const forcedDevInput = turnstileWidgetReducer(state, { type: "dev-input" });
  assert.equal(forcedDevInput.status, "dev-input");
  assert.equal(forcedDevInput.token, "");

  const configured = turnstileWidgetReducer(state, {
    type: "configure",
    siteKeyUsable: false,
    isProduction: true,
  });
  assert.equal(configured.status, "unavailable");
  assert.equal(configured.token, "");

  const configuredDev = turnstileWidgetReducer(state, {
    type: "configure",
    siteKeyUsable: false,
    isProduction: false,
  });
  assert.equal(configuredDev.status, "dev-input");
});

test("reducer de challenge: token, limpieza, reset tras respuesta y tras error de red", () => {
  assert.deepEqual(INITIAL_TURNSTILE_CHALLENGE, { token: "", resetKey: 0 });

  const received = turnstileChallengeReducer(INITIAL_TURNSTILE_CHALLENGE, {
    type: "tokenReceived",
    token: "  tok  ",
  });
  assert.deepEqual(received, { token: "tok", resetKey: 0 });

  const cleared = turnstileChallengeReducer(received, { type: "clearToken" });
  assert.deepEqual(cleared, { token: "", resetKey: 0 });

  const afterResponse = turnstileChallengeReducer(received, {
    type: "resetAfterResponse",
  });
  assert.deepEqual(afterResponse, { token: "", resetKey: 1 });
  assert.deepEqual(afterResponse, resetAfterResponse(received));

  const afterNetwork = turnstileChallengeReducer(received, {
    type: "resetAfterNetworkError",
  });
  assert.deepEqual(afterNetwork, { token: "tok", resetKey: 0 });
  assert.deepEqual(afterNetwork, resetAfterNetworkError(received));
  assert.notEqual(afterNetwork, received);
});

test("shouldResetOnForeground respeta token, ocultamiento y antigüedad", () => {
  assert.equal(
    shouldResetOnForeground({
      hasToken: true,
      hiddenMs: null,
      now: 1000,
      issuedAt: 1000,
    }),
    true,
  );
  assert.equal(
    shouldResetOnForeground({
      hasToken: false,
      hiddenMs: FOREGROUND_RESET_MS - 1,
      now: 1000,
      issuedAt: null,
    }),
    false,
  );
  assert.equal(
    shouldResetOnForeground({
      hasToken: false,
      hiddenMs: FOREGROUND_RESET_MS,
      now: 1000,
      issuedAt: null,
    }),
    true,
  );
  assert.equal(
    shouldResetOnForeground({
      hasToken: false,
      hiddenMs: null,
      now: FOREGROUND_RESET_MS,
      issuedAt: 0,
    }),
    true,
  );
  assert.equal(
    shouldResetOnForeground({
      hasToken: false,
      hiddenMs: null,
      now: FOREGROUND_RESET_MS - 1,
      issuedAt: 0,
    }),
    false,
  );
  assert.equal(
    shouldResetOnForeground({
      hasToken: false,
      hiddenMs: null,
      now: 1000,
      issuedAt: null,
    }),
    false,
  );
});
