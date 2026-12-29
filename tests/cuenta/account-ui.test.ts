import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { formatBobAmount } from "../../src/features/cuenta/lib/format-bob";
import { formatOrderTotal } from "../../src/features/cuenta/lib/format-order-total";
import {
  fulfillmentStatusLabel,
  orderStatusLabel,
  productTypeLabel,
} from "../../src/features/cuenta/lib/status-labels";
import {
  buyerItemState,
  customerOrderStatus,
  orderProgress,
} from "../../src/features/cuenta/lib/order-actions";
import type {
  AccountOrderDTO,
  AccountOrderItemDTO,
} from "../../src/lib/account/dto/types";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const cuentaApp = join(root, "src/app/(cuenta)");

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else if (full.endsWith(".tsx") || full.endsWith(".ts")) out.push(full);
  }
  return out;
}

test("formatBobAmount: numeric text a BOB sin floats", () => {
  assert.equal(formatBobAmount("0.00"), "Bs 0,00");
  assert.equal(formatBobAmount("1234.5"), "Bs 1.234,50");
  assert.equal(formatBobAmount("1000000.05"), "Bs 1.000.000,05");
  assert.equal(formatBobAmount("-25.10"), "Bs -25,10");
  assert.equal(formatBobAmount("raro"), "Bs raro");
});

test("etiquetas de estado conservan el valor crudo si no se conoce", () => {
  assert.equal(orderStatusLabel("completed"), "Completado");
  assert.equal(orderStatusLabel("nuevo_estado"), "nuevo_estado");
  assert.equal(fulfillmentStatusLabel("delivered"), "Entregado");
  assert.equal(fulfillmentStatusLabel("x"), "x");
});

test("AC-P10: /cuenta deja de alimentarse de data/account y sin 2FA/avatar/recarga", () => {
  const files = walk(cuentaApp);
  assert.ok(files.length > 0);
  for (const file of files) {
    const source = readFileSync(file, "utf8");
    assert.equal(
      source.includes("data/account"),
      false,
      `${file} no debe importar data/account`,
    );
    assert.equal(
      source.includes("twoFactorEnabled"),
      false,
      `${file} no debe referenciar 2FA`,
    );
    assert.equal(
      source.includes("avatarUrl"),
      false,
      `${file} no debe referenciar avatar`,
    );
  }
});

test("AC-P7 (actualizado por recarga-billetera-binance): la billetera ofrece recarga vía panel dedicado, sin denominaciones viejas inline", () => {
  const source = readFileSync(join(cuentaApp, "cuenta/billetera/page.tsx"), "utf8");
  const panel = readFileSync(
    join(cuentaApp, "cuenta/billetera/wallet-topup-panel.tsx"),
    "utf8",
  );
  assert.equal(source.includes("denominationsCentavos"), false);
  assert.match(source, /<WalletTopupPanel/);
  assert.equal(panel.includes("denominationsCentavos"), false);
  assert.match(panel, /Recargar saldo/);
});


test("S2 ajustes-dic20: /cuenta/ordenes unifica entregas digitales con filtros y /cuenta/giftcards redirige", () => {
  const ordenes = readFileSync(join(cuentaApp, "cuenta/ordenes/page.tsx"), "utf8");
  const giftcards = readFileSync(join(cuentaApp, "cuenta/giftcards/page.tsx"), "utf8");
  const actions = readFileSync(join(root, "src/features/cuenta/lib/order-actions.ts"), "utf8");
  const shell = readFileSync(join(root, "src/features/cuenta/components/cuenta-shell.tsx"), "utf8");
  const query = readFileSync(join(root, "src/lib/account/queries/account-orders.ts"), "utf8");

  assert.match(ordenes, /loadAccountGiftcards/);
  assert.match(ordenes, /GiftcardsList/);
  assert.match(ordenes, /estado=/);
  assert.match(ordenes, /ORDER_FILTERS/);
  assert.match(ordenes, /data-testid="cuenta-ordenes"|data-testid="cuenta-orden"/);
  assert.match(giftcards, /redirect\("\/cuenta\/ordenes\?vista=entregas"\)/);
  assert.equal(shell.includes("/cuenta/giftcards"), false);
  assert.match(actions, /\/cuenta\/ordenes\?vista=entregas/);
  assert.match(query, /status = ANY\(\$5::text\[\]\)/);
  assert.match(query, /statuses\?: string\[\] \| null/);
});

test("S8 ajustes-dic21: /cuenta/ordenes abre chat de entrega y de soporte por pedido (sin orderItemId)", () => {
  const ordenes = readFileSync(join(cuentaApp, "cuenta/ordenes/page.tsx"), "utf8");
  const actions = readFileSync(join(root, "src/features/cuenta/lib/order-actions.ts"), "utf8");
  const buttonPath = join(root, "src/features/cuenta/components/order-chat-button.tsx");
  const button = readFileSync(buttonPath, "utf8");

  // Pedido con ítems awaiting_manual ⇒ un botón de chat de entrega POR PEDIDO.
  assert.match(ordenes, /awaitingManual/);
  assert.match(ordenes, /topic:\s*"manual_request"/);
  assert.match(ordenes, /orderId:\s*order\.id/);
  assert.match(ordenes, /testId=\{`cuenta-chat-manual-\$\{order\.id\}`\}/);
  assert.match(ordenes, /Abrir chat de entrega/);
  assert.equal(/orderItemId/.test(ordenes), false);
  assert.equal(/orderItemId/.test(button), false);
  assert.match(actions, /fulfillmentStatus === "awaiting_manual"/);

  // Pedido pagado/en preparación/completado ⇒ chat de soporte POR PEDIDO.
  assert.match(ordenes, /"paid"|"fulfilling"|"completed"/);
  assert.match(ordenes, /topic:\s*"order_issue"/);
  assert.match(ordenes, /testId=\{`cuenta-chat-pedido-\$\{order\.id\}`\}/);
  assert.match(ordenes, /Abrir chat de soporte/);

  // El botón cliente: POST al contrato existente, navega al detalle, disable
  // mientras está pendiente y error legible. No abre nada al renderizar.
  assert.match(button, /"use client"/);
  assert.match(button, /\/api\/chat\/conversations/);
  assert.match(button, /method:\s*"POST"/);
  assert.match(button, /JSON\.stringify\(target\)/);
  assert.match(button, /router\.push\(`\/cuenta\/soporte-garantias\/\$\{conversationId\}`\)/);
  assert.match(button, /disabled=\{pending\}/);
  assert.match(button, /role="alert"/);
  assert.match(button, /data\.request\.id|data\?\.request\?\.id/);
  assert.match(button, /onClick=\{handleOpen\}/);
  assert.equal(/useEffect/.test(button), false, "no auto-abre al renderizar");
  assert.equal(/dangerouslySetInnerHTML/.test(button), false);
});

function makeItem(overrides: Partial<AccountOrderItemDTO> = {}): AccountOrderItemDTO {
  return {
    id: "item-1",
    productTitle: "Producto",
    variantName: "Estándar",
    quantity: 1,
    fulfillmentStatus: "delivered",
    productType: "own_stock",
    refundStatus: null,
    deliveredAt: "2026-12-01T00:00:00.000Z",
    productSlug: "producto",
    imagePublicId: null,
    imageVersion: null,
    imageWidth: null,
    imageHeight: null,
    hasDigitalContent: false,
    ...overrides,
  };
}

test("S8 ajustes-dic21: tipo de producto legible y estados del comprador (En revisión / Reembolsado)", () => {
  assert.equal(productTypeLabel("manual_topup"), "Recarga manual");
  assert.equal(productTypeLabel("code_pool"), "Código");
  assert.equal(productTypeLabel("account_pool"), "Cuenta streaming");
  assert.equal(productTypeLabel("manual_chat"), "Entrega manual");
  assert.equal(productTypeLabel("provider"), "Proveedor");
  assert.equal(productTypeLabel("own_stock"), "Stock");
  assert.equal(fulfillmentStatusLabel("failed"), "En revisión");
  assert.equal(fulfillmentStatusLabel("awaiting_manual"), "Pendiente de entrega manual");

  const failed = buyerItemState(makeItem({ fulfillmentStatus: "failed" }));
  assert.equal(failed.label, "En revisión");
  assert.equal(failed.note, "Estamos revisando tu producto; te avisamos cuando se resuelva.");
  assert.equal(failed.note?.includes("Falló"), false);

  const refunded = buyerItemState(
    makeItem({ fulfillmentStatus: "failed", refundStatus: "done" }),
  );
  assert.equal(refunded.label, "Reembolsado");

  const cancelledRefunded = buyerItemState(
    makeItem({ fulfillmentStatus: "cancelled", refundStatus: "done" }),
  );
  assert.equal(cancelledRefunded.label, "Reembolsado");

  const awaiting = buyerItemState(makeItem({ fulfillmentStatus: "awaiting_manual" }));
  assert.equal(awaiting.label, "Pendiente de entrega manual");
});

test("S8 ajustes-dic21: progreso y estado general de un pedido con ítems variados", () => {
  const order: AccountOrderDTO = {
    id: "order-1",
    publicCode: "PNX-1",
    status: "fulfilling",
    createdAt: "2026-12-01T00:00:00.000Z",
    currency: "BOB",
    total: "100.00",
    displayTotal: "100.00",
    displayCurrency: "BOB",
    items: [
      makeItem({ id: "i1", fulfillmentStatus: "delivered" }),
      makeItem({ id: "i2", fulfillmentStatus: "awaiting_manual", productType: "code_pool" }),
      makeItem({ id: "i3", fulfillmentStatus: "failed", productType: "provider" }),
      makeItem({
        id: "i4",
        fulfillmentStatus: "failed",
        productType: "provider",
        refundStatus: "done",
      }),
      makeItem({ id: "i5", fulfillmentStatus: "delivered", productType: "manual_topup" }),
    ],
  };

  const progress = orderProgress(order);
  assert.equal(progress.total, 5);
  assert.equal(progress.delivered, 2);
  assert.equal(progress.refunded, 1);
  assert.equal(progress.underReview, 1);
  assert.equal(progress.resolved, 3);
  assert.equal(progress.awaitingManual, true);
  assert.equal(progress.label, "3 de 5 ítems resueltos");

  const status = customerOrderStatus(order);
  assert.equal(status.label, "En revisión");
  assert.equal(status.clarification, "Hay ítems en revisión. Incluye ítems reembolsados.");

  const completed: AccountOrderDTO = {
    ...order,
    status: "completed",
    items: [
      makeItem({ id: "a", fulfillmentStatus: "delivered" }),
      makeItem({ id: "b", fulfillmentStatus: "failed", refundStatus: "done" }),
    ],
  };
  assert.equal(customerOrderStatus(completed).label, "Completado");

  const inconsistent: AccountOrderDTO = {
    ...order,
    status: "completed",
    items: [makeItem({ id: "a", fulfillmentStatus: "awaiting_manual" })],
  };
  assert.equal(customerOrderStatus(inconsistent).label, "En proceso");
});

test("S8 ajustes-dic21: DTO de cuenta deriva tipo y refund sin exponer campos internos", () => {
  const ordenes = readFileSync(join(cuentaApp, "cuenta/ordenes/page.tsx"), "utf8");
  const query = readFileSync(join(root, "src/lib/account/queries/account-orders.ts"), "utf8");

  assert.match(ordenes, /productTypeLabel\(item\.productType\)/);
  assert.match(ordenes, /buyerItemState\(item\)/);
  assert.match(ordenes, /orderProgress\(order\)/);
  assert.match(ordenes, /customerOrderStatus\(order\)/);
  assert.match(ordenes, /role="progressbar"/);
  assert.match(ordenes, /En revisión \(\{progress\.underReview\}\)/);
  assert.equal(/Falló/.test(ordenes), false);

  assert.match(query, /refunds r/);
  assert.match(query, /r\.status/);
  assert.match(
    query,
    /manual_fulfillment_type IN \('manual_topup', 'code_pool', 'account_pool'\)/,
  );
  assert.equal(/oi\.failure_reason|r\.reason|r\.external_ref/.test(query), false);
});

test("S2 chat-entrega-cliente: el detalle admin de conversación enlaza la cola de entrega manual", () => {
  const detail = readFileSync(
    join(root, "src/app/(admin)/admin/conversaciones/[id]/page.tsx"),
    "utf8",
  );
  assert.match(detail, /data-testid="admin-conversacion-entrega"/);
  assert.match(detail, /href="\/admin\/pedidos\?delivery=manual_pending"/);
  assert.match(detail, /Ir a la entrega/);
  assert.match(detail, /conversation\.topic === "manual_request"/);
  assert.match(detail, /conversation\.orderCode/);
});

test("S7 auditoria-dic20: el total de la orden respeta su moneda y la billetera mantiene BOB", () => {
  assert.equal(formatOrderTotal("1234.50", "USD"), "USD 1.234,50");
  assert.equal(formatOrderTotal("1234.50", "BOB"), "Bs 1.234,50");
  assert.equal(formatOrderTotal("100.00", "XXX"), "Bs 100,00");

  const ordenes = readFileSync(join(cuentaApp, "cuenta/ordenes/page.tsx"), "utf8");
  assert.match(ordenes, /formatOrderTotal\(order\.displayTotal, order\.displayCurrency\)/);
  assert.equal(/formatBobAmount\(order\.total\)/.test(ordenes), false);

  const billetera = readFileSync(join(cuentaApp, "cuenta/billetera/page.tsx"), "utf8");
  assert.match(billetera, /formatWalletAmount\(wallet\.balanceUsd, view\)/);
});
