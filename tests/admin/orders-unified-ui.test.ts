import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  buildLegacyEntregasRedirectUrl,
  parseOrderIdParam,
  parseOrdersSearchParams,
} from "../../src/features/admin/lib/orders-search-params.ts";

const productId = "11111111-1111-4111-8111-111111111111";

test("S1/S4: parsea filtros válidos de la URL y descarta valores inválidos o arrays", () => {
  const parsed = parseOrdersSearchParams({
    delivery: "manual_pending",
    status: "paid",
    email: "cliente@ejemplo.test",
    currency: "USD",
    buyerType: "guest",
    origin: "admin",
    provider: "centralone",
    productId,
    needsAttention: "1",
    junk: "x",
  });
  assert.deepEqual(parsed, {
    delivery: "manual_pending",
    status: "paid",
    email: "cliente@ejemplo.test",
    currency: "USD",
    buyerType: "guest",
    origin: "admin",
    provider: "centralone",
    productId,
    needsAttention: true,
  });

  assert.deepEqual(
    parseOrdersSearchParams({
      delivery: "otro",
      status: "otro",
      email: "no-es-email",
      currency: "EUR",
      buyerType: "mayorista",
      origin: "otro",
      productId: "no-uuid",
      needsAttention: "0",
    }),
    { needsAttention: false },
  );
  assert.deepEqual(parseOrdersSearchParams({ delivery: ["failed", "manual_pending"] }), {});
});

test("S3: deep link de pedido acepta solo UUID y rechaza basura", () => {
  const orderId = "11111111-1111-4111-8111-111111111111";
  assert.equal(parseOrderIdParam(orderId), orderId);
  assert.equal(parseOrderIdParam([orderId]), null);
  assert.equal(parseOrderIdParam("no-es-uuid"), null);
  assert.equal(parseOrderIdParam(undefined), null);
});

test("S1: /entregas-manuales redirige a /admin/pedidos preservando filtros útiles y agregando delivery", () => {
  const defaults = new URL(buildLegacyEntregasRedirectUrl({}), "https://playnex.test");
  assert.equal(defaults.pathname, "/admin/pedidos");
  assert.equal(defaults.searchParams.get("delivery"), "manual_pending");
  assert.equal(defaults.searchParams.size, 1);

  const failed = new URL(buildLegacyEntregasRedirectUrl({ delivery: "failed" }), "https://playnex.test");
  assert.equal(failed.searchParams.get("delivery"), "failed");

  const preserved = new URL(
    buildLegacyEntregasRedirectUrl({
      status: "paid",
      email: "cliente@ejemplo.test",
      currency: "BOB",
      buyerType: "customer",
      origin: "storefront",
      provider: "zonamovie",
      productId,
      needsAttention: "1",
      foo: "bar",
      delivery: "invalido",
    }),
    "https://playnex.test",
  );
  assert.equal(preserved.pathname, "/admin/pedidos");
  assert.equal(preserved.searchParams.get("delivery"), "manual_pending");
  assert.equal(preserved.searchParams.get("status"), "paid");
  assert.equal(preserved.searchParams.get("email"), "cliente@ejemplo.test");
  assert.equal(preserved.searchParams.get("currency"), "BOB");
  assert.equal(preserved.searchParams.get("buyerType"), "customer");
  assert.equal(preserved.searchParams.get("origin"), "storefront");
  assert.equal(preserved.searchParams.get("provider"), "zonamovie");
  assert.equal(preserved.searchParams.get("productId"), productId);
  assert.equal(preserved.searchParams.get("needsAttention"), "1");
  assert.equal(preserved.searchParams.has("foo"), false);
});

test("S1/S3/S4: UI unificada con filtro de entrega, acciones directas y ruta vieja redirigida", () => {
  const pedidosPage = readFileSync("src/app/(admin)/admin/pedidos/page.tsx", "utf8");
  assert.equal(pedidosPage.includes("AdminEntregasView"), false);
  assert.equal(pedidosPage.includes("listAdminDeliveryQueue"), false);
  assert.equal(pedidosPage.includes("admin-entregas"), false);
  assert.match(pedidosPage, /parseOrdersSearchParams/);
  assert.match(pedidosPage, /initialFilters/);
  assert.match(pedidosPage, /listOrders\(adminDeps\(\),/);

  const entregasPage = readFileSync("src/app/(admin)/admin/entregas-manuales/page.tsx", "utf8");
  assert.equal(entregasPage.includes("AdminEntregasView"), false);
  assert.equal(entregasPage.includes("listAdminDeliveryQueue"), false);
  assert.match(entregasPage, /buildLegacyEntregasRedirectUrl/);
  assert.match(entregasPage, /redirect\(/);

  const ownership = readFileSync("src/features/admin/components/admin-config-ownership.tsx", "utf8");
  assert.match(ownership, /href:\s*"\/admin\/pedidos\?delivery=manual_pending"/);
  assert.equal(ownership.includes('href: "/admin/entregas-manuales"'), false);

  const table = readFileSync("src/features/admin/components/admin-orders-table.tsx", "utf8");
  assert.match(table, /initialFilters/);
  assert.match(table, /deliveryItems/);
  assert.match(table, /value="manual_pending"/);
  assert.match(table, /value="failed"/);
  assert.match(table, /Pendiente de entrega manual/);
  assert.match(table, /Entrega fallida/);
  assert.match(table, />Pedido<\/th>/);
  assert.match(table, />Cliente<\/th>/);
  assert.match(table, />Estado<\/th>/);
  assert.match(table, />Total<\/th>/);
  assert.match(table, />Acciones<\/th>/);
  assert.doesNotMatch(table, />Comprador<\/th>/);
  assert.doesNotMatch(table, />Origen<\/th>/);
  assert.doesNotMatch(table, />Atención<\/th>/);
  assert.equal(table.includes("admin-entregas-table"), false);
  assert.match(table, /AdminDeliveryActions/);

  const deliveryUi = readFileSync("src/features/admin/components/admin-entregas-view.tsx", "utf8");
  assert.match(deliveryUi, /deliverManualItemAction/);
  assert.equal(deliveryUi.includes("deliverManualPoolItemAction"), false);
  assert.equal(deliveryUi.includes("listManualPoolUnitsAction"), false);
  assert.equal(deliveryUi.includes("AdminManualPoolDeliveryDrawer"), false);
  assert.equal(deliveryUi.includes("admin-pool-delivery-drawer"), false);
  assert.match(deliveryUi, /Datos enviados por el comprador/);
  assert.match(deliveryUi, /Referencia o confirmación de recarga/);
  assert.match(deliveryUi, /buyerInputFields/);
  assert.match(deliveryUi, /retryFailedItemAction/);
  assert.match(deliveryUi, /releaseFailedItemStockAction/);
  assert.match(deliveryUi, /admin-entrega-drawer/);
  assert.match(deliveryUi, /Exportar|export function AdminDeliveryActions/);
  assert.match(deliveryUi, /Fallo de proveedor · requiere reembolso/);
  assert.match(deliveryUi, /Reembolsar a billetera/);
  assert.match(deliveryUi, /AdminRefundFailedItemModal/);

  const drawer = readFileSync("src/features/admin/components/admin-order-drawer.tsx", "utf8");
  assert.match(drawer, /adminDeliveryStatusLabel/);
  assert.match(drawer, /AdminRefundFailedItemModal/);
  assert.match(drawer, /Reembolsar a billetera/);

  const failuresView = readFileSync("src/features/vemper/components/admin-failures-view.tsx", "utf8");
  assert.match(failuresView, /Fallo de proveedor · requiere reembolso/);
  assert.match(failuresView, /Reembolsar a billetera/);
  assert.match(failuresView, /Resolver por chat/);
  assert.match(failuresView, /AdminRefundFailedItemModal/);
});

test("S1/S2/S3: el modal «Ver detalle» no muestra Comprador, Origen ni Atención y usa labels en español", () => {
  const table = readFileSync("src/features/admin/components/admin-orders-table.tsx", "utf8");
  const modalStart = table.indexOf("function AdminOrderDeliveryModal");
  const modal = table.slice(modalStart);
  assert.ok(modalStart >= 0 && modal.length > 0);

  assert.doesNotMatch(modal, /Comprador/);
  assert.doesNotMatch(modal, /Origen/);
  assert.doesNotMatch(modal, /Atención/);
  assert.match(modal, /Detalle del pedido|Pedido/);
  assert.match(modal, /paymentMethodLabel/);
  assert.match(modal, /paymentStatusLabel/);

  const deliveryUi = readFileSync("src/features/admin/components/admin-entregas-view.tsx", "utf8");
  assert.match(deliveryUi, /delivered: "Entregado"/);
  assert.match(deliveryUi, /pending: "Pendiente"/);
  assert.match(deliveryUi, /Reembolso solicitado/);
  assert.match(deliveryUi, /Reembolso aprobado/);
});

test("S1/S3: «Ver detalle» muestra reembolso por producto/pedido total solo a registrados y avisa a invitados", () => {
  const table = readFileSync("src/features/admin/components/admin-orders-table.tsx", "utf8");
  const modalStart = table.indexOf("function AdminOrderDeliveryModal");
  const modal = table.slice(modalStart);
  assert.ok(modalStart >= 0 && modal.length > 0);

  assert.match(modal, /AdminOrderRefundModal/);
  assert.match(modal, /canRefundItemFromModal/);
  assert.match(modal, /canRefundOrderToWallet/);
  assert.match(modal, /canRefundWholeOrderFromModal/);
  assert.match(modal, /Reembolsar producto/);
  assert.match(modal, /Reembolsar pedido total/);
  assert.match(modal, /Pedido de invitado: el reembolso se coordina por el medio original/);
  assert.match(modal, /hasOperationalWalletRefundAction/);

  const refundModal = readFileSync(
    "src/features/admin/components/admin-order-refund-modal.tsx",
    "utf8",
  );
  assert.match(refundModal, /refundOrderToWalletAction/);
  assert.match(refundModal, /no se puede deshacer/);
  assert.match(refundModal, /orderItemId/);
  assert.match(refundModal, /error\.code/);
  assert.match(refundModal, /admin-order-refund-modal/);
});
