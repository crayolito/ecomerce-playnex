/**
 * S1 — Configuración en el sidebar admin como grupo desplegable con
 * Antifraude como hijo; Pagos pasa a ítem raíz (`/admin/pagos`) y se
 * conservan los títulos de sección del topbar.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { loadComponent, renderToHtml, React } from "../home-editable/render-helper.mjs";

const SIDEBAR = readFileSync(
  "src/features/admin/components/admin-sidebar.tsx",
  "utf8",
);
const sidebarModule = loadComponent(
  "src/features/admin/components/admin-sidebar.tsx",
);
const { AdminSidebar, sectionTitleForPath } = sidebarModule;

test("S1: sectionTitleForPath conserva los títulos de Configuración y sus subpáginas", () => {
  assert.equal(sectionTitleForPath("/admin/configuracion"), "Configuración");
  assert.equal(
    sectionTitleForPath("/admin/configuracion/antifraude"),
    "Configuración de antifraude",
  );
  assert.equal(
    sectionTitleForPath("/admin/configuracion/pagos"),
    "Configuración de pagos",
  );
  assert.equal(
    sectionTitleForPath("/admin/configuracion/pagos/algo"),
    "Configuración de pagos",
  );
  assert.equal(sectionTitleForPath("/admin/pagos"), "Pagos");
});

test("S1: sidebar muestra Configuración con toggle colapsado y Pagos como ítem raíz", () => {
  const html = renderToHtml(React.createElement(AdminSidebar, {}));
  assert.match(html, /href="\/admin\/configuracion"/);
  assert.match(html, /Configuración/);
  assert.match(html, /aria-expanded="false"/);
  assert.match(html, /aria-controls="admin-nav-group-configuracion"/);
  assert.match(html, /Mostrar opciones de Configuración/);
  assert.match(html, /href="\/admin\/pagos"/);
  assert.equal(html.includes('href="/admin/configuracion/antifraude"'), false);
  assert.equal(html.includes('href="/admin/configuracion/pagos"'), false);
});

test("S1: submenú declara hijos con iconos del set y toggle accesible que no cierra el drawer", () => {
  assert.match(SIDEBAR, /href: "\/admin\/configuracion\/antifraude"/);
  assert.doesNotMatch(SIDEBAR, /href: "\/admin\/configuracion\/pagos"/);
  assert.match(SIDEBAR, /href: "\/admin\/pagos"/);
  assert.match(SIDEBAR, /AdminShieldIcon/);
  assert.match(SIDEBAR, /AdminPaymentsIcon/);
  assert.match(SIDEBAR, /AdminChevronDownIcon/);
  assert.match(SIDEBAR, /sectionTitle/);
  assert.match(SIDEBAR, /aria-expanded=\{open\}/);
  assert.match(SIDEBAR, /aria-controls=\{`admin-nav-group-\$\{item\.id\}`\}/);
  assert.match(SIDEBAR, /\? "bg-bg text-action-text"/);

  const toggleStart = SIDEBAR.indexOf("aria-controls={`admin-nav-group-${item.id}`}");
  assert.ok(toggleStart > -1, "debe existir el botón toggle del grupo");
  const toggleEnd = SIDEBAR.indexOf("</button>", toggleStart);
  const toggleSource = SIDEBAR.slice(toggleStart, toggleEnd);
  assert.equal(
    /onNavigate/.test(toggleSource),
    false,
    "el toggle no debe cerrar el drawer móvil",
  );
  assert.match(
    SIDEBAR,
    /pathname === item\.href/,
    "el padre solo se activa en su ruta exacta, no en subrutas de un hijo",
  );
});
