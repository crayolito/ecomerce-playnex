/**
 * S2 — Proveedores en el sidebar admin como grupo desplegable solo con cada
 * proveedor configurado (sin «Todos» ni «Fallos»: los fallos viven en cada
 * proveedor); auto-expandido en `/admin/proveedores...`, hijo activo marcado
 * y títulos de sección del topbar actualizados.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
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
const SIDEBAR_SOURCE = readFileSync(
  "src/features/admin/components/admin-sidebar.tsx",
  "utf8",
);
const sidebarModule = require("../../src/features/admin/components/admin-sidebar.tsx");
const { AdminSidebar, sectionTitleForPath } = sidebarModule;

function renderAt(pathname: string): string {
  currentPathname = pathname;
  return renderToStaticMarkup(React.createElement(AdminSidebar, {}));
}

function anchorTags(html: string, href: string): string[] {
  const matches = html.match(new RegExp(`<a[^>]*href="${href.replace(/\//g, "\\/")}"[^>]*>`, "g"));
  assert.ok(matches && matches.length > 0, `no se encontró el enlace ${href}`);
  return matches;
}

function anchorTag(html: string, href: string): string {
  return anchorTags(html, href)[0];
}

test("S1: sectionTitleForPath indica Proveedores, cada proveedor y fallos", () => {
  assert.equal(sectionTitleForPath("/admin/proveedores"), "Proveedores");
  assert.equal(sectionTitleForPath("/admin/proveedores/centralone"), "Proveedor: Central One");
  assert.equal(sectionTitleForPath("/admin/proveedores/hexz"), "Proveedor: Hexz Recargas");
  assert.equal(sectionTitleForPath("/admin/proveedores/zonamovie"), "Proveedor: ZonaMovie");
  assert.equal(sectionTitleForPath("/admin/proveedores/hexz/catalogo"), "Proveedor: Hexz Recargas");
  assert.equal(sectionTitleForPath("/admin/proveedores/fallos"), "Fallos de proveedores");
  // Configuración y el resto de la navegación siguen intactos.
  assert.equal(sectionTitleForPath("/admin/configuracion"), "Configuración");
  assert.equal(sectionTitleForPath("/admin/configuracion/antifraude"), "Configuración de antifraude");
  assert.equal(sectionTitleForPath("/admin/configuracion/pagos"), "Configuración de pagos");
});

test("S1: Proveedores está colapsado fuera de su ruta y declara sus hijos", () => {
  const html = renderAt("/admin/productos");
  assert.match(html, /href="\/admin\/proveedores"/);
  assert.match(html, /aria-controls="admin-nav-group-proveedores"/);
  assert.match(html, /aria-expanded="false"/);
  assert.match(html, /Mostrar opciones de Proveedores/);
  for (const href of [
    "/admin/proveedores/centralone",
    "/admin/proveedores/hexz",
    "/admin/proveedores/zonamovie",
    "/admin/proveedores/fallos",
  ]) {
    assert.equal(html.includes(`href="${href}"`), false, href);
  }
  assert.equal(html.includes('id="admin-nav-group-proveedores"'), false);
  // El submenú de Configuración sigue presente y colapsado.
  assert.match(html, /aria-controls="admin-nav-group-configuracion"/);
  assert.equal(html.includes('href="/admin/configuracion/pagos"'), false);
});

test("S1: Proveedores se auto-expande en subrutas y marca el hijo activo", () => {
  const html = renderAt("/admin/proveedores/hexz");
  assert.match(html, /aria-expanded="true"/);
  assert.match(html, /Ocultar opciones de Proveedores/);
  for (const href of [
    "/admin/proveedores",
    "/admin/proveedores/centralone",
    "/admin/proveedores/hexz",
    "/admin/proveedores/zonamovie",
  ]) {
    assert.ok(html.includes(`href="${href}"`), href);
  }
  assert.equal(html.includes('href="/admin/proveedores/fallos"'), false);
  assert.match(anchorTag(html, "/admin/proveedores/hexz"), /aria-current="page"/);
  assert.doesNotMatch(anchorTag(html, "/admin/proveedores/centralone"), /aria-current="page"/);
  assert.doesNotMatch(anchorTag(html, "/admin/proveedores"), /aria-current="page"/);
  assert.match(html, /Proveedores/);
});

test("S2: sin hijos Todos/Fallos; en la raíz se marca Proveedores y en fallos el padre", () => {
  const listHtml = renderAt("/admin/proveedores");
  assert.match(listHtml, /aria-expanded="true"/);
  const listAnchors = anchorTags(listHtml, "/admin/proveedores");
  assert.equal(listAnchors.length, 1, "solo el enlace padre");
  assert.match(listAnchors[0], /aria-current="page"/, "el padre es el activo");
  const groupStart = listHtml.indexOf('id="admin-nav-group-proveedores"');
  assert.ok(groupStart >= 0, "submenú desplegado");
  const groupHtml = listHtml.slice(groupStart);
  assert.doesNotMatch(groupHtml, />Todos</);
  assert.doesNotMatch(groupHtml, />Fallos</);
  assert.equal(listHtml.includes('href="/admin/proveedores/fallos"'), false);
  assert.equal((listHtml.match(/aria-current="page"/g) ?? []).length, 1);

  const failuresHtml = renderAt("/admin/proveedores/fallos");
  assert.match(failuresHtml, /aria-expanded="true"/);
  assert.equal(failuresHtml.includes('href="/admin/proveedores/fallos"'), false);
  assert.doesNotMatch(anchorTag(failuresHtml, "/admin/proveedores"), /aria-current="page"/);
  assert.match(failuresHtml, /Central One/);
});

test("S1/S2: el submenú usa el mismo toggle accesible e iconos del set, solo proveedores", () => {
  assert.match(SIDEBAR_SOURCE, /const PROVIDER_CHILDREN/);
  const childrenStart = SIDEBAR_SOURCE.indexOf("const PROVIDER_CHILDREN");
  const childrenEnd = SIDEBAR_SOURCE.indexOf("const CONFIG_CHILDREN");
  assert.ok(childrenStart >= 0 && childrenEnd > childrenStart);
  const childrenSource = SIDEBAR_SOURCE.slice(childrenStart, childrenEnd);
  for (const href of [
    "/admin/proveedores/centralone",
    "/admin/proveedores/hexz",
    "/admin/proveedores/zonamovie",
  ]) {
    assert.ok(childrenSource.includes(`href: "${href}"`), href);
  }
  assert.equal(childrenSource.includes("/admin/proveedores/fallos"), false);
  assert.equal(childrenSource.includes("proveedores-todos"), false);
  assert.equal(childrenSource.includes('label: "Todos"'), false);
  assert.equal(childrenSource.includes('label: "Fallos"'), false);
  assert.match(SIDEBAR_SOURCE, /AdminInventoryIcon/);
  assert.doesNotMatch(SIDEBAR_SOURCE, /AdminPendingIcon/);
  assert.match(SIDEBAR_SOURCE, /aria-expanded=\{open\}/);
  assert.match(SIDEBAR_SOURCE, /aria-controls=\{`admin-nav-group-\$\{item\.id\}`\}/);
});
