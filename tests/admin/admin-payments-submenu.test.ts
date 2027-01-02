/**
 * S4 — Pagos en el sidebar admin como grupo desplegable con un hijo por método
 * (Binance Pay, QR Boliviano, Saldo de la tienda), cada uno con su propia
 * página; auto-expandido en `/admin/pagos...`, hijo activo marcado y títulos
 * de sección del topbar actualizados. Ya no existe vista general que mezcle
 * métodos: `/admin/pagos` redirige al apartado de Binance Pay.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const Module = require("node:module");
const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

let currentPathname = "/";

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
const originalLoad = Module._load;
Module._load = function (request: string, parent: unknown, isMain: boolean) {
  if (request === "server-only") return {};
  if (request === "next/navigation") {
    return {
      __esModule: true,
      useRouter: () => ({ refresh() {}, push() {}, replace() {} }),
      usePathname: () => currentPathname,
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

const { renderToStaticMarkup } = require("react-dom/server");
const sidebarModule = require("../../src/features/admin/components/admin-sidebar.tsx");
const { AdminSidebar, sectionTitleForPath } = sidebarModule;
const PAYMENTS_PAGE_SOURCE = readFileSync(
  "src/app/(admin)/admin/pagos/page.tsx",
  "utf8",
);

function renderAt(pathname: string): string {
  currentPathname = pathname;
  return renderToStaticMarkup(React.createElement(AdminSidebar, {}));
}

function anchorTags(html: string, href: string): string[] {
  const matches = html.match(
    new RegExp(`<a[^>]*href="${href.replace(/\//g, "\\/")}"[^>]*>`, "g"),
  );
  assert.ok(matches && matches.length > 0, `no se encontró el enlace ${href}`);
  return matches;
}

function anchorTag(html: string, href: string): string {
  return anchorTags(html, href)[0];
}

const PAYMENT_CHILD_HREFS = [
  "/admin/pagos/binance-pay",
  "/admin/pagos/qr-bob",
  "/admin/pagos/wallet",
];

test("S4: sectionTitleForPath indica Pagos y cada método", () => {
  assert.equal(sectionTitleForPath("/admin/pagos"), "Pagos");
  assert.equal(sectionTitleForPath("/admin/pagos/binance-pay"), "Pagos: Binance Pay");
  assert.equal(sectionTitleForPath("/admin/pagos/qr-bob"), "Pagos: QR Boliviano");
  assert.equal(
    sectionTitleForPath("/admin/pagos/wallet"),
    "Pagos: Saldo de la tienda",
  );
  // Las demás secciones siguen intactas.
  assert.equal(sectionTitleForPath("/admin/proveedores"), "Proveedores");
  assert.equal(sectionTitleForPath("/admin/configuracion"), "Configuración");
  assert.equal(
    sectionTitleForPath("/admin/configuracion/pagos"),
    "Configuración de pagos",
  );
});

test("S4: Pagos está colapsado fuera de su ruta y declara sus hijos", () => {
  const html = renderAt("/admin/productos");
  assert.match(html, /href="\/admin\/pagos"/);
  assert.match(html, /aria-controls="admin-nav-group-pagos"/);
  assert.match(html, /Mostrar opciones de Pagos/);
  for (const href of PAYMENT_CHILD_HREFS) {
    assert.equal(html.includes(`href="${href}"`), false, href);
  }
  assert.equal(html.includes('id="admin-nav-group-pagos"'), false);
});

test("S4: Pagos se auto-expande en subrutas y marca el hijo activo", () => {
  const html = renderAt("/admin/pagos/qr-bob");
  assert.match(html, /aria-expanded="true"/);
  assert.match(html, /Ocultar opciones de Pagos/);
  for (const href of ["/admin/pagos", ...PAYMENT_CHILD_HREFS]) {
    assert.ok(html.includes(`href="${href}"`), href);
  }
  assert.match(anchorTag(html, "/admin/pagos/qr-bob"), /aria-current="page"/);
  assert.doesNotMatch(
    anchorTag(html, "/admin/pagos/binance-pay"),
    /aria-current="page"/,
  );
  assert.doesNotMatch(anchorTag(html, "/admin/pagos"), /aria-current="page"/);
});

test("S4: en la raíz /admin/pagos se marca el padre y se ve el submenú", () => {
  const html = renderAt("/admin/pagos");
  const listAnchors = anchorTags(html, "/admin/pagos");
  assert.equal(listAnchors.length, 1, "solo el enlace padre");
  assert.match(listAnchors[0], /aria-current="page"/);
  const groupStart = html.indexOf('id="admin-nav-group-pagos"');
  assert.ok(groupStart >= 0, "submenú desplegado");
  const groupHtml = html.slice(groupStart);
  assert.match(groupHtml, /Binance Pay/);
  assert.match(groupHtml, /QR Boliviano/);
  assert.match(groupHtml, /Saldo de la tienda/);
  assert.equal((html.match(/aria-current="page"/g) ?? []).length, 1);
});

test("S4: /admin/pagos redirige a Binance Pay y ya no hay vista general que mezcle métodos", () => {
  assert.match(
    PAYMENTS_PAGE_SOURCE,
    /redirect\(paymentSectionHref\(DEFAULT_PAYMENT_SECTION_KEY, params\)\)/,
  );
  assert.match(PAYMENTS_PAGE_SOURCE, /getSession\(\)/);
  assert.doesNotMatch(PAYMENTS_PAGE_SOURCE, /AdminPaymentsDashboardView/);
  assert.equal(
    existsSync("src/features/admin/components/admin-payments-dashboard-view.tsx"),
    false,
  );
});
