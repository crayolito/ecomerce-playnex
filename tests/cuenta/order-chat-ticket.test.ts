import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const read = (path: string) => readFileSync(join(root, path), "utf8");

const ordersPage = read("src/app/(cuenta)/cuenta/ordenes/page.tsx");
const chatButton = read("src/features/cuenta/components/order-chat-button.tsx");

test("S2: el ticket de soporte del pedido pide motivo y lo envía como nota", () => {
  assert.match(ordersPage, /topic:\s*"order_issue"[\s\S]*?promptNote/);
  assert.match(chatButton, /promptNote\?/);
  assert.match(chatButton, /MAX_NOTE = 280/);
  assert.match(chatButton, /Contanos qué pasó con tu pedido/);
  assert.match(chatButton, /Crear ticket/);
  assert.match(chatButton, /note:\s*trimmed/);
  assert.match(chatButton, /JSON\.stringify\(target\)/);
  assert.match(chatButton, /\/api\/chat\/conversations/);
  assert.match(
    chatButton,
    /router\.push\(`\/cuenta\/soporte-garantias\/\$\{conversationId\}`\)/,
  );
});

test("S2: el chat de entrega manual sigue abriendo directo (sin formulario de nota)", () => {
  assert.match(
    ordersPage,
    /topic:\s*"manual_request",\s*orderId:\s*order\.id\s*\}\}\s*label="Abrir chat de entrega"/,
  );
});
