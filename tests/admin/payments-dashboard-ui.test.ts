/**
 * PAGOS-DASH — verificación estática y de render del apartado `/admin/pagos`:
 * `/admin/pagos` redirige al apartado de Binance Pay (sin vista general que
 * mezcle métodos) y cada método tiene su página propia con sus productos, su
 * configuración y, en Binance Pay, las recargas de saldo.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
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
const METHOD_PAGE = read("src/app/(admin)/admin/pagos/[method]/page.tsx");
const METHOD_VIEW = read(
  "src/features/admin/components/admin-payment-method-view.tsx",
);
const CONFIG_VIEW = read(
  "src/features/admin/components/admin-payment-config-view.tsx",
);
const DATA = read("src/features/admin/data/payments-dashboard.ts");
const SIDEBAR = read("src/features/admin/components/admin-sidebar.tsx");
const ROUTES = read("src/features/admin/lib/payment-section-routes.ts");
const WINDOW_PARAMS = read(
  "src/features/admin/lib/payments-window-params.ts",
);

test("ruta /admin/pagos: guard admin y redirección al apartado de Binance Pay con la ventana", () => {
  assert.match(PAGE, /export const dynamic = "force-dynamic"/);
  assert.match(PAGE, /getSession\(\)/);
  assert.match(PAGE, /redirect\("\/login"\)/);
  assert.match(PAGE, /redirect\("\/"\)/);
  assert.match(PAGE, /if \(session\.role !== "admin"\) redirect\("\/"\)/);
  assert.match(PAGE, /searchParams/);
  assert.match(PAGE, /parsePaymentsWindow/);
  assert.match(PAGE, /paymentSectionHref\(DEFAULT_PAYMENT_SECTION_KEY, params\)/);
  assert.doesNotMatch(PAGE, /AdminPaymentsDashboardView|getPaymentsDashboard/);
  assert.equal(
    existsSync(
      new URL(
        "src/features/admin/components/admin-payments-dashboard-view.tsx",
        ROOT,
      ),
    ),
    false,
  );
});

test("ruta /admin/pagos/[method]: guard admin, 404 en slug desconocido, paginación y configuración propias", () => {
  assert.match(METHOD_PAGE, /export const dynamic = "force-dynamic"/);
  assert.match(METHOD_PAGE, /getSession\(\)/);
  assert.match(METHOD_PAGE, /redirect\("\/login"\)/);
  assert.match(METHOD_PAGE, /if \(session\.role !== "admin"\) redirect\("\/"\)/);
  assert.match(METHOD_PAGE, /paymentSectionKeyFromSlug\(slug\)/);
  assert.match(METHOD_PAGE, /if \(method === null\) notFound\(\)/);
  assert.match(METHOD_PAGE, /getPaymentsDashboard\(adminDeps\(\),/);
  assert.match(METHOD_PAGE, /pages: \{ \[method\]: page \}/);
  assert.match(METHOD_PAGE, /getPaymentConfigView\(\{ db: getPool\(\), env: process\.env \}\)/);
  assert.match(METHOD_PAGE, /listPaymentQrVersions\(/);
  assert.match(METHOD_PAGE, /listPendingQrPayments\(adminDeps\(\)\)/);
  assert.match(METHOD_PAGE, /AdminPaymentConfigView/);
  assert.match(METHOD_PAGE, /onlyMethod=\{configurableMethod\}/);
  assert.match(METHOD_PAGE, /AdminPaymentMethodView/);
  assert.match(METHOD_PAGE, /<Suspense fallback=\{<PaymentMethodFallback \/>\}/);
  assert.match(METHOD_PAGE, /<Suspense fallback=\{<PendingQrFallback \/>\}>/);
  assert.match(METHOD_PAGE, /parsePaymentsWindow/);
  assert.match(METHOD_PAGE, /parsePaymentsPage/);
  assert.match(METHOD_PAGE, /correlationId/);
  assert.match(CONFIG_VIEW, /onlyMethod: "binance_pay" \| "qr_bob"/);
  assert.match(CONFIG_VIEW, /method\.methodCode === onlyMethod/);
  assert.match(CONFIG_VIEW, /const showQrSection = onlyMethod === "binance_pay"/);
  assert.match(CONFIG_VIEW, /\{showQrSection \? \(/);
});

test("rutas de método: un slug por método y query de ventana preservada", () => {
  assert.match(ROUTES, /binance_pay: "binance-pay"/);
  assert.match(ROUTES, /qr_bob: "qr-bob"/);
  assert.match(ROUTES, /wallet: "wallet"/);
  assert.match(ROUTES, /other: "otros"/);
  assert.match(ROUTES, /export function paymentSectionKeyFromSlug/);
  assert.match(ROUTES, /export function paymentSectionHref/);
  assert.match(ROUTES, /DEFAULT_PAYMENT_SECTION_KEY: PaymentSectionKey = "binance_pay"/);
  assert.match(WINDOW_PARAMS, /parsePaymentsWindow/);
  assert.match(WINDOW_PARAMS, /parsePaymentsPage/);
  assert.match(WINDOW_PARAMS, /ISO_DATE_PATTERN/);
});

test("sidebar: Pagos es grupo con un hijo por método (sin la tabla resumen mezclada)", () => {
  assert.match(SIDEBAR, /const PAYMENT_CHILDREN/);
  const start = SIDEBAR.indexOf("const PAYMENT_CHILDREN");
  const end = SIDEBAR.indexOf("const CONFIG_CHILDREN");
  assert.ok(start >= 0 && end > start);
  const block = SIDEBAR.slice(start, end);
  for (const href of [
    "/admin/pagos/binance-pay",
    "/admin/pagos/qr-bob",
    "/admin/pagos/wallet",
  ]) {
    assert.ok(block.includes(`href: "${href}"`), href);
  }
  assert.equal(block.includes("/admin/pagos/otros"), false);
  assert.match(
    SIDEBAR,
    /id: "pagos"[\s\S]*?href: "\/admin\/pagos"[\s\S]*?children: PAYMENT_CHILDREN/,
  );
  assert.match(SIDEBAR, /AdminPaymentsIcon/);
});

test("data layer: lecturas parametrizadas, sin concatenar input ni N+1", () => {
  assert.match(DATA, /readPaymentsByMethod/);
  assert.match(DATA, /countPaidProducts/);
  assert.match(DATA, /readPaidProducts/);
  assert.match(DATA, /readWalletTopupsSummary/);
  assert.match(DATA, /readWalletTopups\(/);
  assert.match(DATA, /wallet_topups/);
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

const EMPTY_DTO = {
  days: 7,
  range: null,
  methods: [
    { methodCode: "binance_pay", paymentCount: 2, totalBob: "150.00" },
    { methodCode: "qr_bob", paymentCount: 1, totalBob: "50.00" },
    { methodCode: "wallet", paymentCount: 0, totalBob: "0.00" },
  ],
  walletTopups: {
    count: 0,
    totalBob: "0.00",
    items: [],
    itemsTotal: 0,
    page: 1,
    pageSize: 25,
    table: { q: "", sort: null, dir: "asc", facets: {}, cols: null },
  },
  products: [],
  productsTotal: 0,
  page: 1,
  pageSize: 25,
};

test("vista de Binance Pay: recargas de saldo (compra de saldo) con su total; otros métodos no las muestran", () => {
  const { AdminPaymentMethodView } = loadComponent(
    "src/features/admin/components/admin-payment-method-view.tsx",
  );
  const data = {
    ...EMPTY_DTO,
    walletTopups: {
      count: 2,
      totalBob: "120.00",
      itemsTotal: 2,
      page: 1,
      pageSize: 25,
      table: { q: "", sort: null, dir: "asc", facets: {}, cols: null },
      items: [
        {
          topupId: "t1",
          noteCode: "ABCDE",
          amountBob: "50.00",
          baseUsdt: "7.18",
          status: "confirmed",
          confirmedAt: "2027-01-01T12:00:00Z",
        },
        {
          topupId: "t2",
          noteCode: "FGHJK",
          amountBob: "70.00",
          baseUsdt: "10.06",
          status: "late_confirmed",
          confirmedAt: "2027-01-01T13:00:00Z",
        },
      ],
    },
  };
  const binanceHtml = renderToHtml(
    React.createElement(AdminPaymentMethodView, {
      data,
      section: {
        key: "binance_pay",
        methodCode: "binance_pay",
        title: "Binance Pay",
        paymentCount: 0,
        totalBob: "0.00",
        productsTotal: 0,
        page: 1,
        pageSize: 25,
        table: { q: "", sort: null, dir: "asc", facets: {}, cols: null },
        products: [],
      },
    }),
  );
  assert.match(binanceHtml, /data-testid="admin-payments-topups-binance_pay"/);
  assert.match(binanceHtml, /Recargas de saldo/);
  assert.match(binanceHtml, /2 recargas de saldo confirmadas/);
  assert.match(binanceHtml, /Total recargado: Bs 120,00/);
  assert.match(binanceHtml, /ABCDE/);
  assert.match(binanceHtml, /FGHJK/);
  assert.match(binanceHtml, /Confirmada tardía/);
  assert.match(binanceHtml, /Bs 50,00/);

  const qrHtml = renderToHtml(
    React.createElement(AdminPaymentMethodView, {
      data,
      section: {
        key: "qr_bob",
        methodCode: "qr_bob",
        title: "QR Boliviano",
        paymentCount: 0,
        totalBob: "0.00",
        productsTotal: 0,
        page: 1,
        pageSize: 25,
        table: { q: "", sort: null, dir: "asc", facets: {}, cols: null },
        products: [],
      },
    }),
  );
  assert.doesNotMatch(qrHtml, /admin-payments-topups-/);
  assert.doesNotMatch(qrHtml, /Recargas de saldo/);

  const walletHtml = renderToHtml(
    React.createElement(AdminPaymentMethodView, {
      data,
      section: {
        key: "wallet",
        methodCode: "wallet",
        title: "Saldo de la tienda",
        paymentCount: 0,
        totalBob: "0.00",
        productsTotal: 0,
        page: 1,
        pageSize: 25,
        table: { q: "", sort: null, dir: "asc", facets: {}, cols: null },
        products: [],
      },
    }),
  );
  assert.doesNotMatch(walletHtml, /admin-payments-topups-/);
});

test("vista de método: solo productos de ese método, total, costo/ganancia y paginación", () => {
  const { AdminPaymentMethodView } = loadComponent(
    "src/features/admin/components/admin-payment-method-view.tsx",
  );
  const html = renderToHtml(
    React.createElement(AdminPaymentMethodView, {
      data: EMPTY_DTO,
      section: {
        key: "qr_bob",
        methodCode: "qr_bob",
        title: "QR Boliviano",
        paymentCount: 2,
        totalBob: "50.00",
        productsTotal: 30,
        page: 2,
        pageSize: 25,
        table: { q: "", sort: null, dir: "asc", facets: {}, cols: null },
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
            methodCode: "qr_bob",
            quantity: 1,
            revenueBob: "20.00",
            costBob: null,
            profitBob: null,
          },
        ],
      },
    }),
  );

  assert.match(html, /data-testid="admin-payments-method-qr_bob"/);
  assert.match(html, /data-testid="admin-payments-section-qr_bob"/);
  assert.match(html, /data-testid="admin-payments-products-qr_bob"/);
  assert.match(html, /QR Boliviano/);
  assert.match(html, /Total cobrado: Bs 50,00/);
  assert.match(html, /30 resultados · página 2 de 2/);
  assert.match(html, /aria-label="Paginación de la tabla"/);
  assert.match(html, /Buscar/);
  assert.match(html, /Columnas/);
  assert.match(html, /Juego A/);
  assert.match(html, /Juego B/);
  assert.match(html, /Bs 30,00/);
  assert.match(html, /Bs 18,00/);
  assert.match(html, /Bs 12,00/);
  assert.match(html, /—/);
  assert.doesNotMatch(html, /Sin método registrado/);
  assert.match(METHOD_VIEW, /formatStoreMoney\(amount, "BOB"\)/);
  assert.doesNotMatch(METHOD_VIEW, /dangerouslySetInnerHTML|__html|innerHTML/);
  assert.doesNotMatch(METHOD_VIEW, /^import "server-only"|from "server-only"/m);
  assert.doesNotMatch(METHOD_VIEW, /features\/admin\/data\//);
});

test("vista de método: sin productos muestra el vacío con el nombre del método", () => {
  const { AdminPaymentMethodView } = loadComponent(
    "src/features/admin/components/admin-payment-method-view.tsx",
  );
  const html = renderToHtml(
    React.createElement(AdminPaymentMethodView, {
      data: EMPTY_DTO,
      section: {
        key: "wallet",
        methodCode: "wallet",
        title: "Saldo de la tienda",
        paymentCount: 0,
        totalBob: "0.00",
        productsTotal: 0,
        page: 1,
        pageSize: 25,
        table: { q: "", sort: null, dir: "asc", facets: {}, cols: null },
        products: [],
      },
    }),
  );
  assert.match(html, /Sin productos pagados con Saldo de la tienda/);
  assert.doesNotMatch(html, /Página 1 de 1/);
  assert.doesNotMatch(html, /Paginación de la tabla/);
});

test("vista de método: en otros/sin método sí muestra la columna Método", () => {
  const { AdminPaymentMethodView } = loadComponent(
    "src/features/admin/components/admin-payment-method-view.tsx",
  );
  const html = renderToHtml(
    React.createElement(AdminPaymentMethodView, {
      data: EMPTY_DTO,
      section: {
        key: "other",
        methodCode: null,
        title: "Sin método registrado u otros métodos",
        paymentCount: 0,
        totalBob: "0.00",
        productsTotal: 1,
        page: 1,
        pageSize: 25,
        table: { q: "", sort: null, dir: "asc", facets: {}, cols: null },
        products: [
          {
            variantId: "v3",
            productTitle: "Alta manual",
            variantName: "Estándar",
            methodCode: null,
            quantity: 1,
            revenueBob: "15.00",
            costBob: null,
            profitBob: null,
          },
        ],
      },
    }),
  );
  assert.match(html, /Método/);
  assert.match(html, /Sin método registrado/);
  assert.match(html, /Alta manual/);
});
