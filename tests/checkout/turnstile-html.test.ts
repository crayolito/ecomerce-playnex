import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { resolveTurnstileSiteKey } from "../../src/features/checkout/lib/turnstile/site-key.ts";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const Module = require("node:module");
const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const originalResolveFilename = Module._resolveFilename;
Module._resolveFilename = function (
  request: string,
  parent: unknown,
  isMain: boolean,
  options?: unknown,
) {
  const target = request.startsWith("@/")
    ? resolve(root, "src", request.slice(2))
    : request;
  return originalResolveFilename.call(this, target, parent, isMain, options);
};
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");

const compileHook = (mod: { _compile: (code: string, filename: string) => void }, filename: string) => {
  const source = readFileSync(filename, "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
    },
    fileName: filename,
  });
  mod._compile(outputText, filename);
};
Module._extensions[".ts"] = compileHook;
Module._extensions[".tsx"] = compileHook;

const {
  TurnstileSlotView,
  TurnstileWidget,
  createTurnstileRenderOptions,
  normalizeTurnstileToken,
} = require("../../src/components/turnstile/index.ts");
const { GuestTurnstileSlot } = require(
  "../../src/features/checkout/components/guest-turnstile-slot.tsx",
);

function withNodeEnv<T>(env: string, fn: () => T): T {
  const mutableEnv = process.env as Record<string, string | undefined>;
  const previous = mutableEnv.NODE_ENV;
  mutableEnv.NODE_ENV = env;
  try {
    return fn();
  } finally {
    if (previous === undefined) delete mutableEnv.NODE_ENV;
    else mutableEnv.NODE_ENV = previous;
  }
}

function renderWidget(props: Record<string, unknown>, nodeEnv = "production"): string {
  return withNodeEnv(nodeEnv, () =>
    renderToStaticMarkup(
      React.createElement(TurnstileWidget, {
        onToken: () => {},
        ...props,
      }),
    ),
  );
}

test("SSR producción con site key usable: widget y ningún input manual", () => {
  const html = renderWidget({ siteKey: "site-key-prod" });
  assert.match(html, /data-testid="turnstile-widget"/);
  assert.match(html, /aria-busy="true"/);
  assert.match(html, /Cargando verificación anti-bot…/);
  assert.equal(html.includes("turnstile-token-input"), false);
  assert.equal(html.includes("turnstile-dev-token"), false);
  assert.equal(html.includes("turnstile-unavailable"), false);
});

test("SSR producción sin site key (y R5 resuelta a null): alerta accesible, sin widget ni input", () => {
  const resolveEnv = {
    NODE_ENV: "production",
    TURNSTILE_SITE_KEY: "1x00000000000000000000AA",
  };
  const warnings: string[] = [];
  const originalWarn = console.warn;
  console.warn = (...args: unknown[]) => warnings.push(args.map(String).join(" "));
  let resolved: string | null;
  try {
    resolved = resolveTurnstileSiteKey(resolveEnv);
  } finally {
    console.warn = originalWarn;
  }
  assert.equal(resolved, null);
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0]!.includes("turnstile.test_key_in_production"), true);
  assert.equal(warnings[0]!.includes("1x00000000000000000000AA"), false);

  const html = renderWidget({ siteKey: resolved });
  assert.match(html, /data-testid="turnstile-unavailable"/);
  assert.match(html, /role="alert"/);
  assert.match(
    html,
    /La verificación anti-bot no está disponible\. Intentá de nuevo más tarde\./,
  );
  assert.equal(html.includes("turnstile-widget"), false);
  assert.equal(html.includes("turnstile-token-input"), false);
  assert.equal(html.includes("turnstile-dev-token"), false);
});

test("SSR producción sin site key: unavailable también con key null directa", () => {
  const html = renderWidget({ siteKey: null });
  assert.match(html, /data-testid="turnstile-unavailable"/);
  assert.equal(html.includes("turnstile-token-input"), false);
  assert.equal(html.includes("turnstile-dev-token"), false);
});

test("SSR desarrollo sin site key: input manual con id, label y atributos accesibles", () => {
  const html = renderWidget(
    {
      siteKey: null,
      devInputId: "turnstile-token",
      invalid: true,
      describedBy: "register-error",
    },
    "development",
  );
  assert.match(html, /data-testid="turnstile-token-input"/);
  assert.match(html, /id="turnstile-token"/);
  assert.match(html, /<label[^>]*for="turnstile-token"/);
  assert.match(html, /autoComplete="off"/);
  assert.match(html, /aria-invalid="true"/);
  assert.match(html, /aria-describedby="register-error"/);
  assert.equal(html.includes("turnstile-widget"), false);
  assert.equal(html.includes("turnstile-unavailable"), false);
});

test("SSR desarrollo con site key: widget y ningún input", () => {
  const html = renderWidget({ siteKey: "site-key-dev" }, "development");
  assert.match(html, /data-testid="turnstile-widget"/);
  assert.equal(html.includes("turnstile-token-input"), false);
  assert.equal(html.includes("turnstile-dev-token"), false);
});

test("SSR vista: error de widget muestra alerta y botón reintentar; expiración es aria-live", () => {
  const errorHtml = renderToStaticMarkup(
    React.createElement(TurnstileSlotView, {
      siteKey: "site-key-prod",
      status: "error",
      isProduction: true,
      onRetry: () => {},
    }),
  );
  assert.match(errorHtml, /role="alert"/);
  assert.match(errorHtml, /Reintentar verificación/);
  assert.match(errorHtml, /min-h-11/);
  assert.equal(errorHtml.includes("turnstile-token-input"), false);

  const expiredHtml = renderToStaticMarkup(
    React.createElement(TurnstileSlotView, {
      siteKey: "site-key-prod",
      status: "expired",
      isProduction: true,
    }),
  );
  assert.match(expiredHtml, /aria-live="polite"/);
  assert.match(expiredHtml, /La verificación venció/);
});

test("normaliza tokens con trim y no usa red durante el render SSR", () => {
  assert.equal(normalizeTurnstileToken("  tok-123  "), "tok-123");
  const originalFetch = globalThis.fetch;
  let fetchCalled = false;
  globalThis.fetch = (() => {
    fetchCalled = true;
    throw new Error("fetch real prohibido");
  }) as typeof fetch;
  try {
    renderWidget({ siteKey: "site-key-prod" });
    renderWidget({ siteKey: null }, "development");
    renderWidget({ siteKey: null });
  } finally {
    globalThis.fetch = originalFetch;
  }
  assert.equal(fetchCalled, false);
});

function renderGuestSlot(props: Record<string, unknown>, nodeEnv: string): string {
  return withNodeEnv(nodeEnv, () =>
    renderToStaticMarkup(
      React.createElement(GuestTurnstileSlot, {
        onToken: () => {},
        ...props,
      }),
    ),
  );
}

test("SSR sentinel GuestTurnstileSlot producción: widget con site key, sin input manual", () => {
  const html = renderGuestSlot({ siteKey: "site-key-prod" }, "production");
  assert.match(html, /data-testid="turnstile-slot"/);
  assert.match(html, /Verificación anti-bot/);
  assert.match(html, /Completá el captcha para crear el pedido como invitado\./);
  assert.match(html, /data-testid="turnstile-widget"/);
  assert.equal(html.includes("turnstile-token-input"), false);
  assert.equal(html.includes("turnstile-dev-token"), false);
  assert.equal(html.includes("turnstile-unavailable"), false);
});

test("SSR sentinel GuestTurnstileSlot producción sin site key: error accesible, sin widget ni input", () => {
  const html = renderGuestSlot({ siteKey: null }, "production");
  assert.match(html, /data-testid="turnstile-slot"/);
  assert.match(html, /data-testid="turnstile-unavailable"/);
  assert.match(html, /role="alert"/);
  assert.match(
    html,
    /La verificación anti-bot no está disponible\. Intentá de nuevo más tarde\./,
  );
  assert.equal(html.includes("turnstile-widget"), false);
  assert.equal(html.includes("turnstile-token-input"), false);
  assert.equal(html.includes("turnstile-dev-token"), false);
});

test("SSR sentinel GuestTurnstileSlot no-producción sin site key: input dev histórico", () => {
  const html = renderGuestSlot({ siteKey: null }, "development");
  assert.match(html, /data-testid="turnstile-slot"/);
  assert.match(html, /data-testid="turnstile-token-input"/);
  assert.match(html, /id="turnstile-dev-token"/);
  assert.match(html, /<label[^>]*for="turnstile-dev-token"/);
  assert.equal(html.includes("turnstile-widget"), false);
  assert.equal(html.includes("turnstile-unavailable"), false);
});

test("SSR sentinel GuestTurnstileSlot no-producción con site key: widget sin input", () => {
  const html = renderGuestSlot({ siteKey: "site-key-dev" }, "development");
  assert.match(html, /data-testid="turnstile-slot"/);
  assert.match(html, /data-testid="turnstile-widget"/);
  assert.equal(html.includes("turnstile-token-input"), false);
  assert.equal(html.includes("turnstile-dev-token"), false);
});

test("opciones y callbacks de render usan el contrato de Cloudflare con tema oscuro y flexible", () => {
  const calls: string[] = [];
  const options = createTurnstileRenderOptions({
    sitekey: "site-key-prod",
    onSuccess: (token: string) => calls.push(`success:${token}`),
    onExpired: () => calls.push("expired"),
    onError: () => calls.push("error"),
    onTimeout: () => calls.push("timeout"),
  });
  assert.deepEqual(Object.keys(options), [
    "sitekey",
    "callback",
    "expired-callback",
    "error-callback",
    "timeout-callback",
    "theme",
    "size",
  ]);
  assert.equal(options.sitekey, "site-key-prod");
  assert.equal(options.theme, "dark");
  assert.equal(options.size, "flexible");

  let captured: typeof options | null = null;
  const api = {
    render: (_container: unknown, received: typeof options) => {
      captured = received;
      return "widget-1";
    },
    reset: () => {},
    remove: () => {},
  };
  const widgetId = api.render({} as HTMLElement, options);
  assert.equal(widgetId, "widget-1");
  assert.equal(captured, options);
  options.callback("token-1");
  options["expired-callback"]();
  options["error-callback"]();
  options["timeout-callback"]();
  assert.deepEqual(calls, [
    "success:token-1",
    "expired",
    "error",
    "timeout",
  ]);
});
