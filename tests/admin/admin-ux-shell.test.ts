import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { loadComponent, renderToHtml, React } from "../home-editable/render-helper.mjs";

const sidebarModule = loadComponent("src/features/admin/components/admin-sidebar.tsx");
const { AdminSidebar, sectionTitleForPath } = sidebarModule;

test("S2: sidebar muestra una sola marca PlayNex Admin", () => {
  const html = renderToHtml(React.createElement(AdminSidebar, {}));
  assert.equal((html.match(/PlayNex Admin/g) ?? []).length, 1);
  assert.match(html, /id: "dashboard"|Dashboard/);
  assert.match(html, /href="\/admin\/productos"/);
  assert.equal(html.includes("Entregas manuales"), false);
  assert.match(html, /data-testid="admin-ver-tienda"/);
  assert.match(html, /href="\/"/);
  assert.match(html, /Ver tienda/);
});

test("S2: sectionTitleForPath deriva el título de la sección desde NAV_ITEMS", () => {
  assert.equal(sectionTitleForPath("/admin"), "Dashboard");
  assert.equal(sectionTitleForPath("/admin/productos"), "Productos");
  assert.equal(sectionTitleForPath("/admin/productos/abc-123"), "Productos");
  assert.equal(sectionTitleForPath("/admin/configuracion"), "Configuración");
  assert.equal(sectionTitleForPath("/admin/configuracion/antifraude"), "Configuración de antifraude");
  assert.equal(sectionTitleForPath("/admin/configuracion/pagos"), "Configuración de pagos");
  assert.equal(sectionTitleForPath("/admin/conversaciones"), "Soporte");
  assert.equal(sectionTitleForPath("/ruta-desconocida"), "Admin");
});

test("S2: shell usa topbar con título y menú de usuario sin repetir la marca", () => {
  const { AdminShell } = loadComponent("src/features/admin/components/admin-shell.tsx");
  const html = renderToHtml(
    React.createElement(
      AdminShell,
      { user: { nombre: "Ana Admin", email: "ana@test.local" } },
      React.createElement("div", { "data-testid": "child" }, "contenido"),
    ),
  );
  assert.match(html, /data-testid="admin-shell"/);
  assert.match(html, /data-testid="admin-topbar"/);
  assert.equal((html.match(/PlayNex Admin/g) ?? []).length, 1);
  assert.match(html, /Ana Admin/);
  assert.match(html, /ana@test\.local/);
  assert.match(html, /aria-haspopup="menu"/);
  assert.match(html, /data-testid="child"/);

  const src = readFileSync("src/features/admin/components/admin-shell.tsx", "utf8");
  assert.match(src, /usePathname\(\)/);
  assert.match(src, /sectionTitleForPath/);
  assert.match(src, /role="menu"/);
  assert.match(src, /data-testid="admin-logout"/);
  assert.match(src, /event\.key === "Escape"/);
  assert.match(src, /pointerdown/);
});

test("S1: dashboard reemplaza el rango inline por botón Personalizado y popover flotante", () => {
  const { WindowSelector } = loadComponent("src/features/admin/components/admin-dashboard-view.tsx");
  const closed = renderToHtml(
    React.createElement(WindowSelector, { days: 30, range: null }),
  );
  assert.match(closed, /7 días/);
  assert.match(closed, /30 días/);
  assert.match(closed, /90 días/);
  assert.match(closed, /Personalizado/);
  assert.match(closed, /aria-haspopup="dialog"/);
  assert.match(closed, /aria-expanded="false"/);
  assert.equal(closed.includes('type="date"'), false);
  assert.equal(closed.includes('data-testid="admin-dashboard-range"'), false);

  const active = renderToHtml(
    React.createElement(WindowSelector, {
      days: 30,
      range: { from: "2026-01-01", to: "2026-01-31" },
    }),
  );
  assert.match(active, /Personalizado/);
  assert.match(active, /aria-pressed="true"/);
  assert.equal(active.includes('type="date"'), false);

  const src = readFileSync(
    "src/features/admin/components/admin-dashboard-view.tsx",
    "utf8",
  );
  assert.match(src, /data-testid="admin-dashboard-range"/);
  assert.match(src, /absolute/);
  assert.match(src, /event\.key === "Escape"/);
  assert.match(src, /pointerdown/);
  assert.match(src, /router\.push\(`\?from=\$\{encodeURIComponent\(from\)\}&to=\$\{encodeURIComponent\(to\)\}`\)/);
});

test("S4: acciones de clientes se compactan en un menú desbordante accesible", () => {
  const { AdminCustomersTable } = loadComponent(
    "src/features/admin/components/admin-customers-table.tsx",
  );
  const rows = [
    {
      id: "u1",
      name: "Cliente Uno",
      email: "uno@test.local",
      role: "customer",
      status: "active",
      anonymized: false,
      createdAt: "2026-01-01T00:00:00.000Z",
      lastLoginAt: null,
      spentBob: "0.00",
      spentUsd: "0.00",
      walletBalanceBob: "0.00",
    },
    {
      id: "u2",
      name: "Revendedor Dos",
      email: "dos@test.local",
      role: "reseller",
      status: "active",
      anonymized: false,
      createdAt: "2026-01-01T00:00:00.000Z",
      lastLoginAt: null,
      spentBob: "10.00",
      spentUsd: "1.50",
      walletBalanceBob: "5.25",
    },
  ];
  const html = renderToHtml(
    React.createElement(AdminCustomersTable, {
      items: rows,
      canModerate: () => true,
      onStatusChange: () => {},
      onResellerChange: () => {},
      onWalletAdjust: () => {},
    }),
  );
  assert.match(html, /aria-label="Acciones para uno@test\.local"/);
  assert.match(html, /aria-label="Acciones para dos@test\.local"/);
  assert.match(html, /aria-haspopup="menu"/);
  assert.match(html, /aria-expanded="false"/);
  assert.equal(html.includes(">Suspender<"), false);
  assert.equal(html.includes(">Hacer revendedor<"), false);
  assert.equal(html.includes(">Quitar revendedor<"), false);

  const blocked = renderToHtml(
    React.createElement(AdminCustomersTable, {
      items: rows,
      canModerate: () => false,
      onStatusChange: () => {},
      onResellerChange: () => {},
      onWalletAdjust: () => {},
    }),
  );
  assert.equal(blocked.includes("aria-label=\"Acciones para"), false);

  const src = readFileSync(
    "src/features/admin/components/admin-customers-table.tsx",
    "utf8",
  );
  assert.match(src, /role="menu"/);
  assert.match(src, /role="menuitem"/);
  assert.match(src, /event\.key === "Escape"/);
  assert.match(src, /pointerdown/);
  for (const label of ["Suspender", "Reactivar", "Hacer revendedor", "Quitar revendedor"]) {
    assert.equal(src.includes(label), true, label);
  }
});


test("S3/S4 ajustes-dic20: dashboard usa etiquetas de estado y admin tiene enlace Ver tienda", () => {
  const dashboard = readFileSync(
    "src/features/admin/components/admin-dashboard-view.tsx",
    "utf8",
  );
  assert.match(dashboard, /import \{ ORDER_STATUS_LABEL \} from "\.\/admin-estado-badge"/);
  assert.match(dashboard, /ORDER_STATUS_LABEL\[row\.status/);
  assert.match(dashboard, /\?\? row\.status/);
  assert.equal(dashboard.includes(">{row.status}<"), false);
  const badge = readFileSync(
    "src/features/admin/components/admin-estado-badge.tsx",
    "utf8",
  );
  assert.match(badge, /export const ORDER_STATUS_LABEL/);
  assert.match(badge, /pending_payment: "Pendiente de pago"/);
  const sidebar = readFileSync(
    "src/features/admin/components/admin-sidebar.tsx",
    "utf8",
  );
  assert.match(sidebar, /AdminStoreIcon/);
  assert.match(sidebar, /Ver tienda/);
});
