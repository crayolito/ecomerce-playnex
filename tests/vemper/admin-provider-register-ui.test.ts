/**
 * S1/S3/S5 — alta de proveedor desde `/admin/proveedores`:
 *  - validación pura del borrador (`provider-register-draft.ts`), mismas reglas
 *    que el schema del servidor;
 *  - render SSR del drawer "Agregar proveedor", del botón en la vista y de los
 *    avisos de saldo (sin sincronizar / bajo umbral / equivalente USD).
 */
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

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
  const target = request.startsWith("@/") ? resolve(root, "src", request.slice(2)) : request;
  return originalResolveFilename.call(this, target, parent, isMain, options);
};

const React = require("react");
const originalLoad = Module._load;
Module._load = function (request: string, parent: unknown, isMain: boolean) {
  if (request === "server-only") return {};
  if (request === "next/navigation") {
    return {
      __esModule: true,
      useRouter: () => ({ refresh() {}, push() {}, replace() {} }),
      usePathname: () => "/admin/proveedores",
      useSearchParams: () => new URLSearchParams(),
    };
  }
  if (request === "next/link") {
    return {
      __esModule: true,
      default: function StubLink({
        href,
        children,
        ...rest
      }: {
        href: unknown;
        children: React.ReactNode;
      }) {
        return React.createElement(
          "a",
          { href: typeof href === "string" ? href : String(href), ...rest },
          children,
        );
      },
    };
  }
  // Evita cargar la cadena de server actions (next/headers, pool) en SSR.
  if (typeof request === "string" && request.includes("/actions/register-provider")) {
    return { registerProviderAction: async () => ({ ok: true, data: { provider: "x" } }) };
  }
  if (typeof request === "string" && request.includes("/actions/update-provider-settings")) {
    return { updateProviderSettingsAction: async () => ({ ok: true, data: {} }) };
  }
  if (typeof request === "string" && request.includes("/actions/import-all-provider-products")) {
    return {
      importAllProviderProductsAction: async () => ({
        ok: true,
        data: {
          provider: "zonamovie",
          productsCreated: 0,
          variantsCreated: 0,
          variantsExisting: 0,
          categoriesCreated: 0,
          costsUpdated: 0,
          skipped: [],
        },
      }),
    };
  }
  return originalLoad.call(this, request, parent, isMain);
};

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

const { renderToStaticMarkup } = require("react-dom/server");
const draftModule = require("../../src/features/vemper/lib/provider-register-draft.ts");
const cardModule = require("../../src/features/vemper/components/admin-provider-card.tsx");
const drawerModule = require("../../src/features/vemper/components/admin-provider-register-drawer.tsx");
const viewModule = require("../../src/features/vemper/components/admin-proveedores-view.tsx");

const {
  buildProviderRegisterPayload,
  emptyProviderDraft,
} = draftModule;
const { AccountCard, balanceStatus, creditsUsdEquivalent } = cardModule;
const { AdminProviderRegisterDrawer } = drawerModule;
const { AdminProveedoresView } = viewModule;

test("draft: proveedor CREDITS válido arma payload con tasa e intervalo", () => {
  const draft = {
    ...emptyProviderDraft(),
    provider: "zonamovie",
    displayName: "ZonaMovie",
    costCurrency: "CREDITS",
    creditsUsdRate: "0.010000",
    syncIntervalMinutes: "45",
    hasWebhooks: true,
    idempotencyWindowSeconds: "600",
  };
  const result = buildProviderRegisterPayload(draft);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(result.payload, {
    provider: "zonamovie",
    displayName: "ZonaMovie",
    costCurrency: "CREDITS",
    creditsUsdRate: "0.010000",
    syncIntervalMinutes: 45,
    hasWebhooks: true,
    idempotencyWindowSeconds: 600,
  });
});

test("draft: USD omite la tasa; ventana vacía ⇒ null", () => {
  const draft = {
    ...emptyProviderDraft(),
    provider: "centralone",
    displayName: "Central One",
    costCurrency: "USD",
    idempotencyWindowSeconds: "",
  };
  const result = buildProviderRegisterPayload(draft);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.payload.costCurrency, "USD");
  assert.equal("creditsUsdRate" in result.payload, false);
  assert.equal(result.payload.idempotencyWindowSeconds, null);
  assert.equal(result.payload.syncIntervalMinutes, 120);
  assert.equal(result.payload.hasWebhooks, false);
});

test("draft: el intervalo de sync admite mínimo 30 min y máximo 480 min", () => {
  const base = {
    ...emptyProviderDraft(),
    provider: "centralone",
    displayName: "Central One",
    costCurrency: "USD",
  };
  const valid30 = buildProviderRegisterPayload({ ...base, syncIntervalMinutes: "30" });
  assert.equal(valid30.ok, true);
  if (valid30.ok) assert.equal(valid30.payload.syncIntervalMinutes, 30);
  const valid480 = buildProviderRegisterPayload({ ...base, syncIntervalMinutes: "480" });
  assert.equal(valid480.ok, true);
  if (valid480.ok) assert.equal(valid480.payload.syncIntervalMinutes, 480);
  const invalid29 = buildProviderRegisterPayload({ ...base, syncIntervalMinutes: "29" });
  assert.equal(invalid29.ok, false);
  if (!invalid29.ok) assert.ok(invalid29.errors.syncIntervalMinutes);
});

test("draft: CREDITS sin tasa, clave inválida e intervalo fuera de rango ⇒ errores de campo", () => {
  const result = buildProviderRegisterPayload({
    ...emptyProviderDraft(),
    provider: "Mal",
    displayName: "",
    costCurrency: "CREDITS",
    creditsUsdRate: "",
    syncIntervalMinutes: "5",
    idempotencyWindowSeconds: "999999",
  });
  assert.equal(result.ok, false);
  if (result.ok) return;
  for (const field of [
    "provider",
    "displayName",
    "creditsUsdRate",
    "syncIntervalMinutes",
    "idempotencyWindowSeconds",
  ] as const) {
    assert.ok(result.errors[field], field);
  }
});

test("draft: tasa cero/no numérica inválida para CREDITS", () => {
  for (const rate of ["0", "0.000000", "abc", "-1"]) {
    const result = buildProviderRegisterPayload({
      ...emptyProviderDraft(),
      provider: "zonamovie",
      displayName: "ZonaMovie",
      costCurrency: "CREDITS",
      creditsUsdRate: rate,
    });
    assert.equal(result.ok, false, rate);
  }
});

test("render: drawer abierto muestra título, campos y botón de registro", () => {
  const html = renderToStaticMarkup(
    React.createElement(AdminProviderRegisterDrawer, {
      open: true,
      onClose: () => {},
      onRegistered: () => {},
    }),
  );
  assert.match(html, /Agregar proveedor/);
  assert.match(html, /Clave del proveedor/);
  assert.match(html, /Nombre visible/);
  assert.match(html, /Moneda de costo/);
  assert.match(html, /Intervalo de sync/);
  assert.match(html, /Registrar proveedor/);
  assert.match(html, /data-testid="admin-provider-register-drawer"/);
});

test("render: /admin/proveedores no muestra el botón Agregar proveedor (solo lectura)", () => {
  const html = renderToStaticMarkup(
    React.createElement(AdminProveedoresView, {
      data: { accounts: [], runs: {}, variants: {}, requests: {}, asOf: new Date().toISOString() },
    }),
  );
  assert.doesNotMatch(html, /Agregar proveedor/);
  assert.doesNotMatch(html, /data-testid="admin-provider-add-cta"/);
  assert.doesNotMatch(html, /data-testid="admin-provider-register-drawer"/);
});

test("tarjeta: saldo nulo ⇒ Sin saldo sincronizado; bajo umbral ⇒ Saldo bajo", () => {
  assert.equal(balanceStatus({ balanceAmount: null, lowBalanceThreshold: "10" }), "unknown");
  assert.equal(balanceStatus({ balanceAmount: "5", lowBalanceThreshold: "10" }), "low");
  assert.equal(balanceStatus({ balanceAmount: "15", lowBalanceThreshold: "10" }), "ok");
  assert.equal(balanceStatus({ balanceAmount: "15", lowBalanceThreshold: null }), "ok");
  assert.equal(creditsUsdEquivalent("100", "0.01", "CREDITS"), "≈ 1.00 USD");
  assert.equal(creditsUsdEquivalent(null, "0.01", "CREDITS"), null);
  assert.equal(creditsUsdEquivalent("100", "0.01", "USD"), null);
});

function account(overrides: Record<string, unknown> = {}) {
  return {
    provider: "zonamovie",
    displayName: "ZonaMovie",
    enabled: true,
    costCurrency: "CREDITS",
    creditsUsdRate: "0.01",
    balanceAmount: null,
    lowBalanceThreshold: "10",
    balanceCheckedAt: null,
    lowBalanceAlertedAt: null,
    lastOkSyncAt: null,
    runningSync: false,
    stale: false,
    syncIntervalMinutes: 30,
    staleAfterIntervals: 3,
    hasWebhooks: false,
    idempotencyWindowSeconds: null,
    variantsTotal: 0,
    variantsMissing: 0,
    variantsLinked: 0,
    ...overrides,
  };
}

function renderCard(overrides: Record<string, unknown>) {
  return renderToStaticMarkup(
    React.createElement(AccountCard, {
      account: account(overrides),
      onError: () => {},
      onDone: () => {},
    }),
  );
}

test("tarjeta render: sin saldo sincronizado muestra aviso fail-closed", () => {
  const html = renderCard({ balanceAmount: null });
  assert.match(html, /Sin saldo sincronizado/);
  assert.match(html, /no se publica stock nuevo hasta sincronizar/);
});

test("tarjeta render: saldo bajo el umbral muestra aviso y equivalente USD", () => {
  const html = renderCard({ balanceAmount: "100", lowBalanceThreshold: "200" });
  assert.match(html, /Saldo bajo/);
  assert.match(html, /no se publica stock nuevo/);
  assert.match(html, /≈ 1\.00 USD/);
});

function importAllButtonTag(html: string): string {
  const match = html.match(/<button[^>]*data-testid="provider-import-all"[^>]*>/);
  assert.ok(match, "no se encontró el botón Traer todos los productos");
  return match[0];
}

test("tarjeta render: proveedor habilitado muestra el botón Traer todos los productos", () => {
  const html = renderCard({ enabled: true });
  assert.match(html, /Traer todos los productos/);
  const tag = importAllButtonTag(html);
  assert.doesNotMatch(tag, /disabled/);
});

test("tarjeta render: proveedor deshabilitado o con sync en curso deshabilita Traer todos", () => {
  const disabled = renderCard({ enabled: false });
  assert.match(disabled, /Traer todos los productos/);
  assert.match(importAllButtonTag(disabled), /disabled/);
  const running = renderCard({ enabled: true, runningSync: true });
  assert.match(importAllButtonTag(running), /disabled/);
});

test("tarjeta render: sin bloques de diagnóstico y con intervalo de sync editable", () => {
  const html = renderCard({});
  assert.equal(html.includes("Últimas corridas de sync"), false);
  assert.equal(html.includes("Espejo del catálogo"), false);
  assert.equal(html.includes("Últimas llamadas al proveedor"), false);
  assert.match(html, /aria-label="Intervalo de sync \(min\) de ZonaMovie"/);
  assert.match(html, /value="30"/);
  assert.match(html, /Guardar intervalo/);
  assert.match(html, /Saldo/);
  assert.match(html, /Último sync OK/);
  assert.match(html, /Variantes vinculadas/);
  assert.match(html, /Traer todos los productos/);

  const src = readFileSync("src/features/vemper/components/admin-provider-card.tsx", "utf8");
  assert.match(src, /syncIntervalMinutes/);
  assert.match(src, /updateProviderSettingsAction\(\{\s*provider: account\.provider,\s*\.\.\.patch/);
  assert.match(src, /save\(\{ syncIntervalMinutes: minutes \}\)/);
});
