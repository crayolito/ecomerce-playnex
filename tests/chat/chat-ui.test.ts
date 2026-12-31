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

  // S6: burbujas estilo WhatsApp (avatar, hora, separador de fecha) y adjuntos.
  assert.match(thread, /data-testid="chat-avatar"/);
  assert.match(thread, /data-testid="chat-time"/);
  assert.match(thread, /data-testid="chat-date-separator"/);
  assert.equal(/data-testid="chat-delivery-badge"/.test(thread), false);
  assert.match(thread, /data-testid="chat-delivery-fields"/);
  assert.match(thread, /data-testid="chat-delivery-field"/);
  assert.match(thread, /data-testid="chat-delivery-copy"/);
  assert.match(thread, /copyTextToClipboard/);
  assert.match(thread, /role="status"/);
  assert.match(thread, /data-testid="chat-image-input"/);
  assert.match(thread, /accept=\{CHAT_IMAGE_ACCEPT\}/);
  assert.match(thread, /data-testid="chat-image-preview"/);
  assert.match(thread, /data-testid="chat-image-remove"/);
  assert.match(thread, /URL\.createObjectURL/);
  assert.match(thread, /URL\.revokeObjectURL/);
  assert.match(thread, /data-testid="chat-char-count"/);
  assert.match(thread, /CHAT_MESSAGE_MAX_LENGTH/);
  assert.match(thread, /uploadChatImage/);
  assert.match(thread, /validateChatImageFile/);
  assert.match(thread, /from "next\/image"/);

  // Cierre por rol/tema: botón solo con canClose; si está bloqueado se explica.
  assert.match(thread, /data-testid="chat-close"/);
  assert.match(thread, /data-testid="chat-close-blocked"/);
  assert.match(thread, /canClose/);
  assert.match(thread, /closeBlockedReason/);
});

test("S6: subida de imagen del chat firma con image-sign, sube a Cloudinary y valida metadata/tamaño", () => {
  const upload = read("src/features/chat/lib/upload-chat-image.ts");
  assert.match(upload, /\/api\/chat\/conversations\/\$\{encodeURIComponent\(conversationId\)\}\/image-sign/);
  assert.match(upload, /validateImageFileMetadata/);
  assert.match(upload, /validateUploadSignature/);
  assert.match(upload, /uploadToCloudinaryWithVersion/);
  assert.match(upload, /CHAT_IMAGE_MAX_BYTES/);
  assert.match(upload, /publicId/);
  assert.match(upload, /version/);

  const helper = read("src/components/admin/image-field/upload-to-cloudinary.ts");
  assert.match(helper, /export async function uploadToCloudinaryWithVersion/);
  assert.match(helper, /readVersion\(parsed\)/);
});

test("S5/S7: detalle admin cablea contexto de entrega, panel, modal y reglas de cierre", () => {
  const detail = read("src/app/(admin)/admin/conversaciones/[id]/page.tsx");
  assert.match(detail, /getManualDeliveryContext/);
  assert.match(detail, /<DeliveryPanel/);
  assert.match(detail, /topic=\{conversation\.topic\}/);
  assert.match(detail, /canClose=\{conversation\.canClose\}/);
  assert.match(detail, /closeBlockedReason=\{conversation\.closeBlockedReason\}/);

  const panel = read("src/features/chat/components/delivery-panel.tsx");
  assert.match(panel, /\/delivery-context/);
  assert.match(panel, /\/delivery-complete/);
  assert.match(panel, /"delivery-open"/);
  assert.match(panel, /"delivery-edit"/);
  assert.match(panel, /Editar entrega/);
  assert.match(panel, /Completar entrega/);
  assert.match(panel, /Confirmar y completar/);
  assert.match(panel, /Se entrega desde la cola de entregas/);
  assert.match(panel, /DELIVERY_ALREADY_DONE/);
  assert.match(panel, /router\.refresh\(\)/);
  assert.match(panel, /\{!draftable \?/);

  const modal = read("src/features/chat/components/delivery-modal.tsx");
  assert.match(modal, /\/delivery-draft/);
  assert.match(modal, /Un código por línea/);
  assert.match(modal, /data-testid="delivery-code-counter"/);
  assert.match(modal, /validateCodePoolInput/);
  assert.match(modal, /validateAccountPoolInput/);
  assert.match(modal, /Correo \*/);
  assert.match(modal, /Contraseña \*/);
  assert.match(modal, /Perfil \(opcional\)/);
  assert.match(modal, /Fecha de corte \(opcional\)/);
  assert.match(modal, /data-testid="delivery-account-block"/);
  assert.match(modal, /data-testid="delivery-submit"/);
  assert.match(modal, /data-testid="delivery-modal-error"/);
  assert.match(modal, /deliveryApiErrorMessage/);
  assert.match(modal, /orderItemId/);
});

test("S5: bandeja admin con filtros server-side, búsqueda por código/email y cierre según canClose", () => {
  const list = read("src/features/chat/components/admin-conversations-list.tsx");
  assert.match(list, /name="status"/);
  assert.match(list, /name="topic"/);
  assert.match(list, /name="q"/);
  assert.match(list, /Abiertas/);
  assert.match(list, /Cerradas/);
  assert.match(list, /Todas/);
  assert.match(list, /Buscar por código de pedido o email/);
  assert.match(list, /request\.canClose/);
  assert.match(list, /closeBlockedMessage/);
  assert.match(list, /data-testid="admin-conversacion-cierre-bloqueado"/);
  assert.match(list, /data-testid="admin-conversaciones-reglas"/);
  assert.match(list, /Reglas de cierre/);

  const page = read("src/app/(admin)/admin/conversaciones/page.tsx");
  assert.match(page, /La consulta general/);
  assert.match(page, /solo lo cierra un admin/);
  assert.match(page, /se cierra automáticamente al completar la entrega/);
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
  assert.match(detail, /canClose=\{conversation\.canClose\}/);
  assert.match(detail, /closeBlockedReason=\{conversation\.closeBlockedReason\}/);
  assert.match(detail, /topic=\{conversation\.topic\}/);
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
    "src/features/chat/components/delivery-panel.tsx",
    "src/features/chat/components/delivery-modal.tsx",
    "src/features/chat/components/chat-icons.tsx",
    "src/features/chat/lib/chat-ui.ts",
    "src/features/chat/lib/upload-chat-image.ts",
  ];
  for (const file of files) {
    const content = read(file);
    assert.equal(/dangerouslySetInnerHTML/.test(content), false, file);
    assert.equal(/\bsetInterval\s*\(/.test(content), false, file);
    assert.equal(/localStorage|sessionStorage/.test(content), false, file);
  }
});
