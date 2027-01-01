/**
 * PAGOS-DASH — verificación estática y de render del apartado `/admin/pagos`.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  loadComponent,
  renderToHtml,
  React,
} from "../home-editable/render-helper.mjs";

const ROOT = new URL("../../", import.meta.url);
const read = (path: string): string =>
  readFileSync(new URL(path, ROOT), "utf8");

const PAGE = read("src/app/(admin)/admin/pagos/page.tsx");
const VIEW = read(
  "src/features/admin/components/admin-payments-dashboard-view.tsx",
);
const DATA = read("src/features/admin/data/payments-dashboard.ts");
const SIDEBAR = read("src/features/admin/components/admin-sidebar.tsx");

test("ruta /admin/pagos: Server Component dinámico con guard admin y Suspense", () => {
  assert.match(PAGE, /export const dynamic = "force-dynamic"/);
  assert.match(PAGE, /getSession\(\)/);
  assert.match(PAGE, /redirect\("\/login"\)/);
  assert.match(PAGE, /redirect\("\/"\)/);
  assert.match(PAGE, /if \(session\.role !== "admin"\) redirect\("\/"\)/);
  assert.match(PAGE, /getPaymentsDashboard\(adminDeps\(\)/);
  assert.match(PAGE, /AdminPaymentsDashboardView/);
  assert.match(PAGE, /<Suspense fallback=\{<PaymentsFallback \/>\}/);
  assert.match(PAGE, /correlationId/);
  assert.match(PAGE, /searchParams/);
  assert.match(PAGE, /parseWindow/);
});

test("sidebar: Pagos es ítem raíz y la página de configuración sigue enlazada", () => {
  assert.match(SIDEBAR, /id: "pagos"[\s\S]*?href: "\/admin\/pagos"/);
  assert.match(SIDEBAR, /SECTION_TITLE_OVERRIDES/);
  assert.match(SIDEBAR, /"\/admin\/configuracion\/pagos"/);
  assert.match(VIEW, /href="\/admin\/configuracion\/pagos"/);
  assert.match(VIEW, /Configurar pagos y QR/);
});

test("data layer: lecturas parametrizadas, sin concatenar input ni N+1", () => {
  assert.match(DATA, /readPaymentsByMethod/);
  assert.match(DATA, /countPaidProducts/);
  assert.match(DATA, /readPaidProducts/);
  assert.match(DATA, /p\.status = 'confirmed'/);
  assert.match(
    DATA,
    /PAID_ORDER_STATUSES = "\('paid', 'fulfilling', 'completed'\)"/,
  );
  assert.match(DATA, /WHERE o\.status IN \$\{PAID_ORDER_STATUSES\}/);
  assert.match(DATA, /LIMIT \$\$\{w\.nextIndex\}/);
  assert.match(DATA, /fx_rate_to_bob/);
  assert.match(DATA, /cost_bob/);
  assert.doesNotMatch(DATA, /for\s*\(/);
});

test("vista: renderiza ingresos por método, productos pagados y ganancia sin inventar", () => {
  const { AdminPaymentsDashboardView } = loadComponent(
    "src/features/admin/components/admin-payments-dashboard-view.tsx",
  );
  const data = {
    days: 7,
    range: null,
    methods: [
      {
        methodCode: "binance_pay",
        paymentCount: 2,
        totalBob: "150.00",
      },
      { methodCode: "qr_bob", paymentCount: 1, totalBob: "50.00" },
      { methodCode: "wallet", paymentCount: 0, totalBob: "0.00" },
    ],
    products: [
      {
        variantId: "v1",
        productTitle: "Juego A",
        variantName: "Estándar",
        methodCode: "qr_bob",
        quantity: 3,
        revenueBob: "30.00",
        costBob: "18.00",
        profitBob: "12.00",
      },
      {
        variantId: "v2",
        productTitle: "Juego B",
        variantName: "Premium",
        methodCode: null,
        quantity: 1,
        revenueBob: "15.00",
        costBob: null,
        profitBob: null,
      },
    ],
    productsTotal: 2,
    page: 1,
    pageSize: 25,
  };
  const html = renderToHtml(
    React.createElement(AdminPaymentsDashboardView, { data }),
  );

  assert.match(html, /data-testid="admin-payments-dashboard"/);
  assert.match(html, /data-testid="admin-payments-methods"/);
  assert.match(html, /data-testid="admin-payments-products"/);
  assert.match(html, /Binance Pay/);
  assert.match(html, /QR Boliviano/);
  assert.match(html, /Saldo de la tienda/);
  assert.match(html, /Bs 150,00/);
  assert.match(html, /Bs 50,00/);
  assert.match(html, /Juego A/);
  assert.match(html, /Juego B/);
  assert.match(html, /Sin método registrado/);
  assert.match(html, /Bs 30,00/);
  assert.match(html, /Bs 18,00/);
  assert.match(html, /Bs 12,00/);
  assert.match(html, /—/);
  assert.match(html, /Últimos 7 días/);
  assert.match(VIEW, /formatStoreMoney\(amount, "BOB"\)/);
  assert.doesNotMatch(VIEW, /dangerouslySetInnerHTML|__html|innerHTML/);
  assert.doesNotMatch(VIEW, /^import "server-only"|from "server-only"/m);
  assert.doesNotMatch(VIEW, /features\/admin\/data\//);
});

test("vista: muestra paginación server-side cuando hay más de una página", () => {
  const { AdminPaymentsDashboardView } = loadComponent(
    "src/features/admin/components/admin-payments-dashboard-view.tsx",
  );
  const html = renderToHtml(
    React.createElement(AdminPaymentsDashboardView, {
      data: {
        days: 30,
        range: { from: "2026-01-01", to: "2026-01-31" },
        methods: [],
        products: [],
        productsTotal: 60,
        page: 2,
        pageSize: 25,
      },
    }),
  );
  assert.match(html, /Sin métodos de pago registrados/);
  assert.match(html, /Página 2 de 3/);
  assert.match(html, /Anterior/);
  assert.match(html, /Siguiente/);
});
