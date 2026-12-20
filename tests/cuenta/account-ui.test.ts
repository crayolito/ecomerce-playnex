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
} from "../../src/features/cuenta/lib/status-labels";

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

test("AC-P7: la billetera no ofrece recarga", () => {
  const source = readFileSync(join(cuentaApp, "cuenta/billetera/page.tsx"), "utf8");
  assert.equal(source.includes("denominationsCentavos"), false);
  assert.equal(/>\s*Recargar\s*</.test(source), false);
  assert.equal(source.includes("<input"), false);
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

test("S1 chat-entrega-cliente: /cuenta/ordenes ofrece chat de entrega por ítem manual y chat de soporte por pedido", () => {
  const ordenes = readFileSync(join(cuentaApp, "cuenta/ordenes/page.tsx"), "utf8");
  const buttonPath = join(root, "src/features/cuenta/components/order-chat-button.tsx");
  const button = readFileSync(buttonPath, "utf8");

  // Ítem en awaiting_manual ⇒ chat manual con orderItemId.
  assert.match(ordenes, /fulfillmentStatus === "awaiting_manual"/);
  assert.match(ordenes, /topic:\s*"manual_request"/);
  assert.match(ordenes, /orderItemId:\s*item\.id/);
  assert.match(ordenes, /data-testid=\{`cuenta-chat-manual-\$\{item\.id\}`\}|testId=\{`cuenta-chat-manual-\$\{item\.id\}`\}/);
  assert.match(ordenes, /Abrir chat de entrega/);

  // Pedido pagado/en preparación/completado sin ítems manuales ⇒ chat de soporte.
  assert.match(ordenes, /"paid"|"fulfilling"|"completed"/);
  assert.match(ordenes, /topic:\s*"order_issue"/);
  assert.match(ordenes, /orderId:\s*order\.id/);
  assert.match(ordenes, /cuenta-chat-pedido-\$\{order\.id\}/);
  assert.match(ordenes, /Abrir chat de soporte/);

  // El botón cliente: POST al contrato existente, navega al detalle, disable
  // mientras está pendiente y error legible.
  assert.match(button, /"use client"/);
  assert.match(button, /\/api\/chat\/conversations/);
  assert.match(button, /method:\s*"POST"/);
  assert.match(button, /JSON\.stringify\(target\)/);
  assert.match(button, /router\.push\(`\/cuenta\/soporte-garantias\/\$\{conversationId\}`\)/);
  assert.match(button, /disabled=\{pending\}/);
  assert.match(button, /role="alert"/);
  assert.match(button, /data\.request\.id|data\?\.request\?\.id/);
  assert.equal(/dangerouslySetInnerHTML/.test(button), false);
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
  assert.match(ordenes, /formatOrderTotal\(order\.total, order\.currency\)/);
  assert.equal(/formatBobAmount\(order\.total\)/.test(ordenes), false);

  const billetera = readFileSync(join(cuentaApp, "cuenta/billetera/page.tsx"), "utf8");
  assert.match(billetera, /formatBobAmount\(wallet\.balance\)/);
});
