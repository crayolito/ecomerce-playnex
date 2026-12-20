import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { resolveTurnstileSiteKey } from "../../src/features/checkout/lib/turnstile/site-key.ts";
import { accountErrorCopy } from "../../src/features/cuenta/lib/account-error-copy.ts";
import {
  INITIAL_TURNSTILE_CHALLENGE,
  turnstileChallengeReducer,
  turnstileWidgetReducer,
  initialTurnstileWidgetState,
} from "../../src/components/turnstile/model.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const require = createRequire(import.meta.url);
const ts = require("typescript");
const Module = require("node:module");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");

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

const originalLoad = Module._load;
Module._load = function (
  request: string,
  parent: { filename?: string } | undefined,
  isMain: boolean,
) {
  if (request === "server-only") return {};
  if (request === "next/link") {
    return {
      __esModule: true,
      default: ({ href, children, ...rest }: Record<string, unknown>) =>
        React.createElement("a", { href, ...rest }, children as unknown),
    };
  }
  if (request === "next/image") {
    return {
      __esModule: true,
      default: (props: Record<string, unknown>) =>
        React.createElement("img", {
          src: props.src,
          alt: props.alt,
          width: props.width,
          height: props.height,
          className: props.className,
        }),
    };
  }
  if (request === "next/navigation") {
    return {
      useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }),
      usePathname: () => "/",
      useSearchParams: () => new URLSearchParams(),
    };
  }
  if (
    parent?.filename?.includes("register-form") &&
    request.includes("actions/auth-actions")
  ) {
    return { registerAction: async () => ({ ok: true }) };
  }
  return originalLoad.call(this, request, parent, isMain);
};

const compileHook = (
  mod: { _compile: (code: string, filename: string) => void },
  filename: string,
) => {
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

const { TurnstileSlot } = require(
  "../../src/features/cuenta/components/turnstile-slot.tsx",
);
const { PasswordResetForm } = require(
  "../../src/features/cuenta/components/password-reset-form.tsx",
);
const { RegisterForm } = require(
  "../../src/features/auth-pages/components/register-form.tsx",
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

function renderSlot(
  props: Record<string, unknown>,
  nodeEnv = "production",
): string {
  return withNodeEnv(nodeEnv, () =>
    renderToStaticMarkup(
      React.createElement(TurnstileSlot, {
        siteKey: "site-key-prod",
        onToken: () => {},
        showError: false,
        errorId: "captcha-error",
        ...props,
      }),
    ),
  );
}

function renderResetForm(
  props: Record<string, unknown>,
  nodeEnv = "production",
): string {
  return withNodeEnv(nodeEnv, () =>
    renderToStaticMarkup(
      React.createElement(PasswordResetForm, {
        token: null,
        turnstileSiteKey: "site-key-prod",
        ...props,
      }),
    ),
  );
}

function renderRegisterForm(
  props: Record<string, unknown>,
  nodeEnv = "production",
): string {
  return withNodeEnv(nodeEnv, () =>
    renderToStaticMarkup(
      React.createElement(RegisterForm, {
        preview: { showFieldError: false, showLoading: false, showSubmitError: false },
        countries: [{ code: "+591", label: "Bolivia", dialCode: "+591", flag: "BO" }],
        defaultCountryCode: "591",
        turnstileSiteKey: "site-key-prod",
        ...props,
      }),
    ),
  );
}

function read(relativePath: string) {
  return readFileSync(join(root, relativePath), "utf8");
}

function listFiles(dir: string): string[] {
  const absolute = join(root, dir);
  const out: string[] = [];
  for (const entry of readdirSync(absolute)) {
    const child = join(absolute, entry);
    if (statSync(child).isDirectory()) out.push(...listFiles(relative(root, child)));
    else if (/\.(ts|tsx)$/.test(child)) out.push(child);
  }
  return out;
}

test("AC-CUENTA-1: widget único compartido y sin implementación paralela", () => {
  const widgetFiles = listFiles("src/components/turnstile");
  const renderFiles = widgetFiles.filter((file) =>
    read(relative(root, file)).includes("api.render("),
  );
  assert.equal(renderFiles.length, 1);
  assert.equal(
    relative(root, renderFiles[0]!),
    "src/components/turnstile/TurnstileWidget.tsx",
  );

  const featureFiles = listFiles("src/features").filter(
    (file) =>
      read(relative(root, file)).includes("window.turnstile") ||
      read(relative(root, file)).includes("challenges.cloudflare.com/turnstile/v0/api.js") ||
      read(relative(root, file)).includes("createTurnstileScriptLoader"),
  );
  assert.deepEqual(featureFiles, []);

  const slotCuenta = read("src/features/cuenta/components/turnstile-slot.tsx");
  assert.match(slotCuenta, /import \{ TurnstileWidget \} from "@\/components\/turnstile"/);
  assert.match(slotCuenta, /<TurnstileWidget/);
  assert.match(slotCuenta, /devInputId="turnstile-token"/);
  assert.equal(slotCuenta.includes("input"), false);
  assert.equal(slotCuenta.includes("NEXT_PUBLIC_"), false);

  const portDefinitions = listFiles("src").filter((file) =>
    read(relative(root, file)).includes(
      "export function createTurnstileCaptchaPort",
    ),
  );
  assert.deepEqual(
    portDefinitions.map((file) => relative(root, file)),
    ["src/features/checkout/lib/turnstile/verify.ts"],
  );
  assert.match(
    read("src/features/cuenta/lib/captcha.ts"),
    /createTurnstileCaptchaPort/,
  );
});

test("AC-CUENTA-2: register y recuperar-contrasena son request-time y resuelven server-side", () => {
  const registerPage = read("src/app/(auth)/register/page.tsx");
  assert.equal(registerPage.trimStart().startsWith('"use client"'), false);
  assert.match(registerPage, /import \{ connection \} from "next\/server"/);
  assert.match(registerPage, /<Suspense[\s\S]*?<RegisterPageBody/);
  assert.ok(
    registerPage.indexOf("await connection()") <
      registerPage.indexOf("resolveTurnstileSiteKey()"),
  );
  assert.match(registerPage, /turnstileSiteKey=\{turnstileSiteKey\}/);
  assert.match(
    registerPage,
    /from "@\/features\/checkout\/lib\/turnstile\/site-key"/,
  );

  const resetPage = read("src/app/(auth)/recuperar-contrasena/page.tsx");
  assert.equal(resetPage.trimStart().startsWith('"use client"'), false);
  assert.match(resetPage, /import \{ connection \} from "next\/server"/);
  assert.match(resetPage, /<Suspense[\s\S]*?<RecuperarContrasenaBody/);
  assert.ok(
    resetPage.indexOf("await connection()") <
      resetPage.indexOf("resolveTurnstileSiteKey()"),
  );
  assert.match(resetPage, /turnstileSiteKey=\{turnstileSiteKey\}/);
  assert.match(
    resetPage,
    /from "@\/features\/checkout\/lib\/turnstile\/site-key"/,
  );

  const featureFiles = [
    ...listFiles("src/features/cuenta"),
    ...listFiles("src/features/auth-pages"),
  ].filter((file) => /\.(ts|tsx)$/.test(file));
  for (const file of featureFiles) {
    const source = read(relative(root, file));
    assert.equal(
      source.includes("TURNSTILE_SITE_KEY"),
      false,
      `${relative(root, file)} no debe leer process.env.TURNSTILE_SITE_KEY`,
    );
    assert.equal(
      source.includes("resolveTurnstileSiteKey"),
      false,
      `${relative(root, file)} recibe la key por prop`,
    );
  }
});

test("AC-CUENTA-3: TurnstileSlot en producción con site key: widget y sin input manual", () => {
  const html = renderSlot({ siteKey: "site-key-prod" });
  assert.match(html, /data-testid="turnstile-slot"/);
  assert.match(html, /Verificación anti-bot/);
  assert.match(html, /Completa el captcha para continuar\./);
  assert.match(html, /data-testid="turnstile-widget"/);
  assert.equal(html.includes("turnstile-token-input"), false);
  assert.equal(html.includes("turnstile-token"), false);
  assert.equal(html.includes("turnstile-dev-token"), false);
  assert.equal(html.includes("turnstile-unavailable"), false);
});

test("AC-CUENTA-3/6: TurnstileSlot producción sin site key o R5: alerta accesible sin widget ni input", () => {
  const env = {
    NODE_ENV: "production",
    TURNSTILE_SITE_KEY: "3x00000000000000000000AA",
  };
  const warnings: string[] = [];
  const originalWarn = console.warn;
  console.warn = (...args: unknown[]) => warnings.push(args.map(String).join(" "));
  let resolved: string | null;
  try {
    resolved = resolveTurnstileSiteKey(env);
  } finally {
    console.warn = originalWarn;
  }
  assert.equal(resolved, null);
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0]!.includes("TURNSTILE_SITE_KEY"), true);
  assert.equal(warnings[0]!.includes(env.TURNSTILE_SITE_KEY), false);

  for (const siteKey of [resolved, null]) {
    for (const showError of [false, true]) {
      const html = renderSlot({ siteKey, showError });
      assert.match(html, /data-testid="turnstile-unavailable"/);
      assert.match(html, /role="alert"/);
      assert.match(
        html,
        /La verificación anti-bot no está disponible\. Intenta de nuevo más tarde\./,
      );
      assert.equal(html.includes("turnstile-widget"), false);
      assert.equal(html.includes("turnstile-token-input"), false);
      assert.equal(html.includes("turnstile-token"), false);
      assert.equal(html.includes("turnstile-dev-token"), false);
    }
  }
});

test("AC-CUENTA-4: TurnstileSlot no-producción sin site key conserva input dev; con site key monta widget", () => {
  const devHtml = renderSlot({ siteKey: null }, "development");
  assert.match(devHtml, /data-testid="turnstile-token-input"/);
  assert.match(devHtml, /id="turnstile-token"/);
  assert.match(devHtml, /<label[^>]*for="turnstile-token"/);
  assert.match(devHtml, /autocomplete="off"/i);
  assert.equal(devHtml.includes("turnstile-widget"), false);
  assert.equal(devHtml.includes("turnstile-unavailable"), false);

  const withKeyHtml = renderSlot({ siteKey: "site-key-dev" }, "development");
  assert.match(withKeyHtml, /data-testid="turnstile-widget"/);
  assert.equal(withKeyHtml.includes("turnstile-token-input"), false);
  assert.equal(withKeyHtml.includes('id="turnstile-token"'), false);
});

test("AC-CUENTA-6: pantalla de recuperación SSR producción/dev y sin captcha con token", () => {
  const prodHtml = renderResetForm({ token: null, turnstileSiteKey: "site-key-prod" });
  assert.match(prodHtml, /data-testid="turnstile-slot"/);
  assert.match(prodHtml, /data-testid="turnstile-widget"/);
  assert.equal(prodHtml.includes("turnstile-token-input"), false);
  assert.equal(prodHtml.includes("turnstile-token"), false);
  assert.equal(prodHtml.includes("turnstile-dev-token"), false);

  const prodNoKey = renderResetForm({ token: null, turnstileSiteKey: null });
  assert.match(prodNoKey, /data-testid="turnstile-unavailable"/);
  assert.match(prodNoKey, /role="alert"/);
  assert.equal(prodNoKey.includes("turnstile-widget"), false);
  assert.equal(prodNoKey.includes("turnstile-token-input"), false);

  const devNoKey = renderResetForm(
    { token: null, turnstileSiteKey: null },
    "development",
  );
  assert.match(devNoKey, /data-testid="turnstile-token-input"/);
  assert.match(devNoKey, /id="turnstile-token"/);

  const completeHtml = renderResetForm({ token: "token-valido" });
  assert.equal(completeHtml.includes("turnstile-slot"), false);
  assert.equal(completeHtml.includes("turnstile-token-input"), false);
  assert.match(completeHtml, /Contraseña nueva/);
});

test("AC-CUENTA-6: pantalla de registro SSR producción/dev y submit deshabilitado sin token", () => {
  const prodHtml = renderRegisterForm({ turnstileSiteKey: "site-key-prod" });
  assert.match(prodHtml, /data-testid="register-form"/);
  assert.match(prodHtml, /data-testid="turnstile-slot"/);
  assert.match(prodHtml, /data-testid="turnstile-widget"/);
  assert.match(prodHtml, /data-testid="submit-button"[^>]*disabled=""/);
  assert.equal(prodHtml.includes("turnstile-token-input"), false);
  assert.equal(prodHtml.includes("turnstile-token"), false);
  assert.equal(prodHtml.includes("turnstile-dev-token"), false);

  const prodNoKey = renderRegisterForm({ turnstileSiteKey: null });
  assert.match(prodNoKey, /data-testid="turnstile-unavailable"/);
  assert.match(prodNoKey, /role="alert"/);
  assert.match(prodNoKey, /data-testid="submit-button"[^>]*disabled=""/);
  assert.equal(prodNoKey.includes("turnstile-widget"), false);
  assert.equal(prodNoKey.includes("turnstile-token-input"), false);

  const devNoKey = renderRegisterForm(
    { turnstileSiteKey: null },
    "development",
  );
  assert.match(devNoKey, /data-testid="turnstile-token-input"/);
  assert.match(devNoKey, /id="turnstile-token"/);
  assert.match(devNoKey, /data-testid="submit-button"[^>]*disabled=""/);
});

test("AC-CUENTA-5: callbacks limpian token y CAPTCHA_FAILED resetea token/resetKey", () => {
  let widget = initialTurnstileWidgetState({
    siteKeyUsable: true,
    isProduction: true,
  });
  widget = turnstileWidgetReducer(widget, {
    type: "success",
    token: "token-ok",
    widgetId: "w1",
    generation: widget.generation,
  });
  assert.equal(widget.token, "token-ok");
  const expired = turnstileWidgetReducer(widget, {
    type: "expired",
    widgetId: "w1",
    generation: widget.generation,
  });
  assert.equal(expired.token, "");
  assert.equal(expired.status, "expired");
  const errored = turnstileWidgetReducer(widget, {
    type: "widget-error",
    widgetId: "w1",
    generation: widget.generation,
  });
  assert.equal(errored.token, "");
  const timedOut = turnstileWidgetReducer(widget, {
    type: "widget-timeout",
    widgetId: "w1",
    generation: widget.generation,
  });
  assert.equal(timedOut.token, "");

  const withToken = turnstileChallengeReducer(INITIAL_TURNSTILE_CHALLENGE, {
    type: "tokenReceived",
    token: "token-gastado",
  });
  const afterCaptchaFailed = turnstileChallengeReducer(withToken, {
    type: "resetAfterResponse",
  });
  assert.equal(afterCaptchaFailed.token, "");
  assert.equal(afterCaptchaFailed.resetKey, 1);
  assert.equal(accountErrorCopy("CAPTCHA_FAILED").includes("detail"), false);
  assert.equal(accountErrorCopy("CAPTCHA_FAILED").includes("sql"), false);
  assert.equal(
    accountErrorCopy("CAPTCHA_FAILED"),
    "No pudimos verificar que no eres un robot. Intenta de nuevo.",
  );
});

test("AC-CUENTA-5: forms integran hook, reset tras respuesta y bloqueo sin token", () => {
  const register = read(
    "src/features/auth-pages/components/register-form.tsx",
  );
  assert.match(register, /useTurnstileChallenge\(\)/);
  assert.match(register, /siteKey=\{turnstileSiteKey\}/);
  assert.match(register, /onToken=\{setTokenFromWidget\}/);
  assert.match(register, /resetKey=\{turnstileResetKey\}/);
  assert.match(register, /turnstileEmpty = turnstileToken\.trim\(\) === ""/);
  assert.match(register, /submitDisabled = requiredEmpty \|\| turnstileEmpty \|\| isLoading/);
  assert.match(register, /receivedResponse = true/);
  assert.match(register, /if \(receivedResponse\) resetCaptchaAfterResponse\(\);/);
  assert.match(register, /else resetCaptchaAfterNetworkError\(\);/);
  assert.match(register, /authActionMessage\(actionError\.error\.code\)/);
  assert.equal(register.includes(".detail"), false);

  const reset = read("src/features/cuenta/components/password-reset-form.tsx");
  assert.match(reset, /useTurnstileChallenge\(\)/);
  assert.match(reset, /<RequestResetForm siteKey=\{turnstileSiteKey\} \/>/);
  assert.match(reset, /<TurnstileSlot[\s\S]*?siteKey=\{siteKey\}/);
  assert.match(reset, /resetKey=\{turnstileResetKey\}/);
  assert.match(reset, /disabled=\{pending \|\| email\.trim\(\) === "" \|\| turnstileToken === ""\}/);
  assert.match(reset, /receivedResponse = true/);
  assert.match(reset, /if \(receivedResponse\) resetCaptchaAfterResponse\(\);/);
  assert.match(reset, /else resetCaptchaAfterNetworkError\(\);/);
  assert.match(reset, /accountErrorCopy\(problem\.code\)/);
  assert.equal(reset.includes("problem.detail"), false);
  assert.equal(reset.includes("detail"), false);
  assert.equal(reset.includes("TurnstileSlot"), true);
  assert.equal(reset.match(/<TurnstileSlot/g)?.length, 1);
});
