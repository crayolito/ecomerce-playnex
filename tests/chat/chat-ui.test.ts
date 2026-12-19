import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

function read(path: string): string {
  return readFileSync(join(process.cwd(), path), "utf8");
}

test("ChatThread: carga inicial server-side, cursor after/before, polling con setTimeout, backoff, visibilidad y sin HTML", () => {
  const thread = read("src/features/chat/components/chat-thread.tsx");
  assert.match(thread, /initialMessages:\s*ChatMessagesPageDTO/);
  assert.match(thread, /before=\$\{encodeURIComponent\(olderCursor\)\}/);
  assert.match(thread, /after=\$\{encodeURIComponent\(cursorOf\(last\)\)\}/);
  assert.match(thread, /setTimeout/);
  assert.equal(/\bsetInterval\s*\(/.test(thread), false);
  assert.match(thread, /document\.hidden/);
  assert.match(thread, /visibilitychange/);
  assert.match(thread, /POLL_MAX_BACKOFF_MS\s*=\s*60_000/);
  assert.match(thread, /res\.status\s*===\s*429/);
  assert.match(thread, /x-order-token/);
  assert.match(thread, /useParams/);
  assert.equal(/dangerouslySetInnerHTML/.test(thread), false);
  assert.equal(/localStorage|sessionStorage/.test(thread), false);
  // Formulario disabled por estado cerrado (solo lectura).
  assert.match(thread, /status === "closed"/);
  assert.match(thread, /Solicitud cerrada/);
  // Carga de mensajes anteriores y render como texto escapado por React.
  assert.match(thread, /Cargar mensajes anteriores/);
  assert.match(thread, /\{message\.body\}/);
});

test("Admin: inbox enlaza detalle, detalle server-side responde el hilo y drawer inicia/abre chat", () => {
  const list = read("src/features/chat/components/admin-conversations-list.tsx");
  assert.match(list, /\/admin\/conversaciones\/\$\{request\.id\}/);
  assert.match(list, /admin-conversacion-abrir/);

  const detailPath = "src/app/(admin)/admin/conversaciones/[id]/page.tsx";
  assert.ok(existsSync(detailPath));
  const detail = read(detailPath);
  assert.match(detail, /export const dynamic = "force-dynamic"/);
  assert.match(detail, /getSession/);
  assert.match(detail, /session\.role !== "admin"/);
  assert.match(detail, /getAdminConversation/);
  assert.match(detail, /listMessagesForConversation/);
  assert.match(detail, /<ChatThread[\s\S]*viewerRole="admin"/);
  assert.match(detail, /status=\{conversation\.status\}/);

  const drawer = read("src/features/admin/components/admin-order-drawer.tsx");
  assert.match(drawer, /\/admin\/conversaciones\/\$\{detail\.conversationId\}/);
  assert.match(drawer, /Ver conversación/);
  assert.match(drawer, /\/api\/chat\/conversations\/admin/);
  assert.match(drawer, /Iniciar chat/);
  assert.match(drawer, /data-testid="admin-order-chat-message"/);
});

test("Cliente: soporte enlaza el detalle y el hilo se responde con sesión dueña", () => {
  const list = read(
    "src/features/cuenta/components/support/support-requests-list.tsx",
  );
  assert.match(list, /\/cuenta\/soporte-garantias\/\$\{request\.id\}/);
  assert.match(list, /Ver conversación/);

  const detailPath = "src/app/(cuenta)/cuenta/soporte-garantias/[id]/page.tsx";
  assert.ok(existsSync(detailPath));
  const detail = read(detailPath);
  assert.match(detail, /export const dynamic = "force-dynamic"/);
  assert.match(detail, /getCuentaSession/);
  assert.match(detail, /getConversationForThread/);
  assert.match(detail, /listMessagesForConversation/);
  assert.match(detail, /<ChatThread[\s\S]*viewerRole="customer"/);
});

test("Invitado: /pedido/[token] carga los hilos de sus solicitudes y los muestra en el apartado de soporte", () => {
  const page = read("src/app/(shop)/pedido/[token]/page.tsx");
  assert.match(page, /listMessagesForConversation/);
  assert.match(page, /<GuestChatThreads\s+threads=\{initialThreads\}/);
  assert.match(page, /viewer:\s*\{\s*kind:\s*"guest",\s*token\s*\}/);
  assert.match(page, /<GuestSupportPanel\s+initialRequests=\{initialRequests\}/);
  assert.equal(/GuestChatThreads[^>]*token=/.test(page), false);

  const threads = read("src/features/chat/components/guest-chat-threads.tsx");
  assert.match(threads, /<ChatThread[\s\S]*viewerRole="guest"/);
  assert.match(threads, /status=\{thread\.status\}/);
  assert.equal(/dangerouslySetInnerHTML/.test(threads), false);
});

test("No se reintroduce render HTML inseguro ni polling agresivo en componentes de chat", () => {
  const files = [
    "src/features/chat/components/chat-thread.tsx",
    "src/features/chat/components/guest-chat-threads.tsx",
    "src/features/chat/components/guest-support-panel.tsx",
    "src/features/chat/components/admin-conversations-list.tsx",
  ];
  for (const file of files) {
    const content = read(file);
    assert.equal(/dangerouslySetInnerHTML/.test(content), false, file);
    assert.equal(/\bsetInterval\s*\(/.test(content), false, file);
  }
});
