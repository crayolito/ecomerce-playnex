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
import {
  TURNSTILE_SCRIPT_URL,
  createTurnstileScriptLoader,
  type TurnstileLoaderDeps,
} from "../../src/components/turnstile/load-turnstile-script.ts";
import type { TurnstileApi } from "../../src/components/turnstile/types.ts";

class FakeScript {
  src = "";
  async = false;
  defer = false;
  parentNode: FakeParent | null = null;
  attrs = new Map<string, string>();
  listeners = new Map<string, Set<() => void>>();

  setAttribute(name: string, value: string) {
    this.attrs.set(name, value);
  }

  addEventListener(type: string, listener: () => void) {
    const set = this.listeners.get(type) ?? new Set<() => void>();
    set.add(listener);
    this.listeners.set(type, set);
  }

  removeEventListener(type: string, listener: () => void) {
    this.listeners.get(type)?.delete(listener);
  }

  emit(type: string) {
    for (const listener of [...(this.listeners.get(type) ?? [])]) listener();
  }

  remove() {
    this.parentNode?.removeChild(this);
    this.parentNode = null;
  }
}

class FakeParent {
  children: FakeScript[] = [];

  appendChild(node: FakeScript) {
    this.children.push(node);
    node.parentNode = this;
    return node;
  }

  removeChild(node: FakeScript) {
    this.children = this.children.filter((child) => child !== node);
    if (node.parentNode === this) node.parentNode = null;
    return node;
  }
}

function fakeApi(): TurnstileApi {
  return {
    render: () => "widget-1",
    reset: () => {},
    remove: () => {},
  };
}

function createEnv(options?: {
  existingScript?: FakeScript;
  initialApi?: TurnstileApi;
}) {
  const parent = new FakeParent();
  const existing = options?.existingScript ?? null;
  if (existing) parent.appendChild(existing);
  let created = 0;
  const doc = {
    head: parent,
    body: parent,
    documentElement: parent,
    createElement: (tag: string) => {
      assert.equal(tag, "script");
      created += 1;
      return new FakeScript();
    },
    querySelector: (selector: string) => {
      assert.equal(selector, "script[data-turnstile-script]");
      return existing;
    },
  } as unknown as Document;
  const rawWin: { turnstile?: TurnstileApi } = {
    turnstile: options?.initialApi,
  };
  const win = rawWin as unknown as Window & { turnstile?: TurnstileApi };
  return {
    doc,
    win,
    rawWin,
    parent,
    getCreated: () => created,
  };
}

function loaderDeps(
  env: ReturnType<typeof createEnv>,
  timeoutMs = 100,
): TurnstileLoaderDeps {
  return { document: env.doc, window: env.win, timeoutMs };
}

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

test("loader reutiliza window.turnstile existente sin tocar el DOM", async () => {
  const api = fakeApi();
  const env = createEnv({ initialApi: api });
  const load = createTurnstileScriptLoader(loaderDeps(env));
  assert.equal(await load(), api);
  assert.equal(env.getCreated(), 0);
  assert.equal(env.parent.children.length, 0);
});

test("loader inyecta script explícito una sola vez y resuelve en load", async () => {
  const env = createEnv();
  const load = createTurnstileScriptLoader(loaderDeps(env));
  const first = load();
  const second = load();
  assert.equal(first, second);
  assert.equal(env.parent.children.length, 1);
  assert.equal(env.getCreated(), 1);

  const script = env.parent.children[0]!;
  assert.equal(script.src, TURNSTILE_SCRIPT_URL);
  assert.equal(script.async, true);
  assert.equal(script.defer, true);
  assert.equal(script.attrs.get("data-turnstile-script"), "");

  const api = fakeApi();
  env.rawWin.turnstile = api;
  script.emit("load");
  assert.equal(await first, api);
  assert.equal(await second, api);

  assert.equal(await load(), api);
  assert.equal(env.parent.children.length, 1);
});

test("loader reutiliza un script existente en el documento", async () => {
  const existing = new FakeScript();
  const env = createEnv({ existingScript: existing });
  const load = createTurnstileScriptLoader(loaderDeps(env));
  const pending = load();
  assert.equal(env.getCreated(), 0);
  assert.equal(env.parent.children.length, 1);

  const api = fakeApi();
  env.rawWin.turnstile = api;
  existing.emit("load");
  assert.equal(await pending, api);
});

test("loader rechaza, limpia el script y permite reintentar", async () => {
  const env = createEnv();
  const load = createTurnstileScriptLoader(loaderDeps(env));
  const first = load();
  const script = env.parent.children[0]!;
  script.emit("error");
  await assert.rejects(first, /No se pudo cargar Turnstile/);
  assert.equal(env.parent.children.length, 0);
  assert.equal(script.parentNode, null);

  const retry = load();
  assert.equal(env.getCreated(), 2);
  assert.equal(env.parent.children.length, 1);
  const secondScript = env.parent.children[0]!;
  assert.notEqual(secondScript, script);
  const api = fakeApi();
  env.rawWin.turnstile = api;
  secondScript.emit("load");
  assert.equal(await retry, api);
});

test("loader rechaza si el load no expone window.turnstile", async () => {
  const env = createEnv();
  const load = createTurnstileScriptLoader(loaderDeps(env));
  const pending = load();
  const script = env.parent.children[0]!;
  script.emit("load");
  await assert.rejects(pending, /Turnstile no disponible/);
  assert.equal(env.parent.children.length, 0);
});

test("loader rechaza por timeout y limpia el script", async () => {
  const env = createEnv();
  const load = createTurnstileScriptLoader(loaderDeps(env, 10));
  const pending = load();
  await assert.rejects(pending, /Tiempo agotado cargando Turnstile/);
  assert.equal(env.parent.children.length, 0);
});

test("loader rechaza sin documento o window inyectados", async () => {
  const load = createTurnstileScriptLoader({
    document: undefined,
    window: undefined,
  });
  await assert.rejects(load(), /Turnstile no disponible/);
});

test("loader no realiza ninguna petición fetch real", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (() => {
    throw new Error("fetch real prohibido");
  }) as typeof fetch;
  try {
    const env = createEnv();
    const load = createTurnstileScriptLoader(loaderDeps(env));
    const pending = load();
    const api = fakeApi();
    env.rawWin.turnstile = api;
    env.parent.children[0]!.emit("load");
    assert.equal(await pending, api);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
