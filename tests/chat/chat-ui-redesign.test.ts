import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import {
  CHAT_IMAGE_ACCEPT,
  CHAT_IMAGE_ALLOWED_FORMATS,
  CHAT_IMAGE_MAX_BYTES,
  CHAT_MESSAGE_MAX_LENGTH,
  chatApiErrorMessage,
  closeBlockedMessage,
  countCodeLines,
  deliveryApiErrorMessage,
  formatDayLabel,
  formatTime,
  groupMessagesByDay,
  isOwnMessage,
  senderInitials,
  senderLabel,
  validateAccountPoolInput,
  validateCodePoolInput,
} from "../../src/features/chat/lib/chat-ui.ts";
import type { ChatMessageDTO } from "../../src/features/chat/domain/types.ts";

function read(path: string): string {
  return readFileSync(join(process.cwd(), path), "utf8");
}

const UI_FILES = [
  "src/features/chat/components/chat-thread.tsx",
  "src/features/chat/components/chat-icons.tsx",
  "src/features/chat/components/delivery-modal.tsx",
  "src/features/chat/components/delivery-panel.tsx",
  "src/features/chat/components/admin-conversations-list.tsx",
  "src/features/chat/components/guest-chat-threads.tsx",
  "src/features/chat/components/guest-support-panel.tsx",
  "src/features/chat/lib/chat-ui.ts",
  "src/features/chat/lib/upload-chat-image.ts",
  "src/app/(admin)/admin/conversaciones/[id]/page.tsx",
  "src/app/(admin)/admin/conversaciones/page.tsx",
  "src/app/(cuenta)/cuenta/soporte-garantias/[id]/page.tsx",
  "src/app/(shop)/pedido/[token]/page.tsx",
];

function message(overrides: Partial<ChatMessageDTO> & { id: string; createdAt: string }): ChatMessageDTO {
  return {
    kind: "text",
    senderType: "customer",
    body: "hola",
    editedAt: null,
    readAt: null,
    imageSrc: null,
    imageWidth: null,
    imageHeight: null,
    imageFormat: null,
    orderItemId: null,
    deliveryFields: null,
    editable: false,
    ...overrides,
  };
}

test("S6 chat: límites, formatos de imagen y helpers de emisor propios/ajenos", () => {
  assert.equal(CHAT_MESSAGE_MAX_LENGTH, 4000);
  assert.equal(CHAT_IMAGE_MAX_BYTES, 5 * 1024 * 1024);
  assert.deepEqual([...CHAT_IMAGE_ALLOWED_FORMATS], ["jpg", "png", "webp"]);
  assert.equal(CHAT_IMAGE_ACCEPT, "image/jpeg,image/png,image/webp");

  const adminMsg = message({ id: "m1", createdAt: new Date().toISOString(), senderType: "admin" });
  const customerMsg = message({ id: "m2", createdAt: new Date().toISOString(), senderType: "customer" });
  const systemMsg = message({ id: "m3", createdAt: new Date().toISOString(), senderType: "system" });

  assert.equal(isOwnMessage(adminMsg, "admin"), true);
  assert.equal(isOwnMessage(customerMsg, "admin"), false);
  assert.equal(isOwnMessage(customerMsg, "customer"), true);
  assert.equal(isOwnMessage(customerMsg, "guest"), true);
  assert.equal(isOwnMessage(adminMsg, "customer"), false);
  assert.equal(isOwnMessage(systemMsg, "admin"), false);

  assert.equal(senderLabel("admin", "admin"), "Soporte");
  assert.equal(senderLabel("admin", "customer"), "Soporte");
  assert.equal(senderLabel("customer", "admin"), "Cliente");
  assert.equal(senderLabel("customer", "customer"), "Vos");
  assert.equal(senderLabel("customer", "guest"), "Vos");
  assert.equal(senderLabel("system", "admin"), "Sistema");
  assert.equal(senderInitials("admin"), "SO");
  assert.equal(senderInitials("customer"), "CL");
  assert.equal(senderInitials("system"), "S");
});

test("S6 chat: horas y separadores por día (Hoy / Ayer / fecha)", () => {
  const now = new Date(2026, 11, 21, 12, 0, 0);
  const todayMorning = new Date(2026, 11, 21, 9, 5, 0).toISOString();
  const todayLater = new Date(2026, 11, 21, 10, 30, 0).toISOString();
  const yesterday = new Date(2026, 11, 20, 18, 0, 0).toISOString();
  const older = new Date(2026, 11, 19, 8, 0, 0).toISOString();

  assert.equal(formatTime(todayMorning), "09:05");
  assert.equal(formatDayLabel(todayMorning, now), "Hoy");
  assert.equal(formatDayLabel(yesterday, now), "Ayer");
  assert.match(formatDayLabel(older, now), /19/);

  const groups = groupMessagesByDay(
    [
      message({ id: "a", createdAt: todayMorning }),
      message({ id: "b", createdAt: todayLater }),
      message({ id: "c", createdAt: yesterday }),
      message({ id: "d", createdAt: older }),
    ],
    now,
  );
  assert.equal(groups.length, 3);
  assert.equal(groups[0].label, "Hoy");
  assert.equal(groups[0].items.length, 2);
  assert.equal(groups[1].label, "Ayer");
  assert.equal(groups[1].items.length, 1);
  assert.equal(groups[2].items[0].id, "d");
});

test("S6 chat: reglas de cierre y copy de errores de contrato", () => {
  assert.match(closeBlockedMessage("closed") ?? "", /solo lectura/);
  assert.match(closeBlockedMessage("admin_only") ?? "", /Solo un administrador/);
  assert.match(
    closeBlockedMessage("manual_request_auto") ?? "",
    /Se cierra automáticamente al completar la entrega/,
  );
  assert.equal(closeBlockedMessage(null), null);

  assert.match(chatApiErrorMessage("CHAT_CONVERSATION_CLOSED"), /solo lectura/);
  assert.match(chatApiErrorMessage("CHAT_RATE_LIMITED"), /Demasiados mensajes/);
  assert.match(chatApiErrorMessage("CHAT_NOT_PARTICIPANT"), /permiso/);
  assert.match(chatApiErrorMessage("CHAT_CLOSE_ADMIN_ONLY"), /administrador/);
  assert.match(
    chatApiErrorMessage("CHAT_CLOSE_NOT_ALLOWED"),
    /completar la entrega/,
  );
  assert.match(chatApiErrorMessage("CHAT_IMAGE_INVALID"), /JPG, PNG o WebP/);
  assert.match(chatApiErrorMessage("IMAGE_TOO_LARGE"), /5 MB/);
  assert.match(chatApiErrorMessage("IMAGE_TYPE_NOT_ALLOWED"), /JPG, PNG o WebP/);
  assert.match(chatApiErrorMessage("IMAGE_UPLOAD_NOT_CONFIGURED"), /no está configurada/);
  assert.equal(
    chatApiErrorMessage("CODIGO_DESCONOCIDO_XYZ", "Detalle presentable."),
    "Detalle presentable.",
  );
  const fallback = chatApiErrorMessage("CODIGO_DESCONOCIDO_XYZ", null);
  assert.equal(fallback.includes("CODIGO_DESCONOCIDO_XYZ"), false);

  assert.match(deliveryApiErrorMessage("DELIVERY_ALREADY_DONE"), /ya fue completada/);
  assert.match(deliveryApiErrorMessage("DELIVERY_DRAFT_MISSING"), /Primero envía/);
  assert.match(deliveryApiErrorMessage("DELIVERY_DRAFT_INVALID"), /no es válido/);
  assert.match(deliveryApiErrorMessage("CHAT_CONVERSATION_CLOSED"), /cerrada/);
  assert.equal(
    deliveryApiErrorMessage("OTRO_CODIGO", "Mensaje del backend."),
    "Mensaje del backend.",
  );
});

test("S7 modal: code_pool exige exactamente quantity líneas trim, sin vacíos, duplicados ni < >", () => {
  const ok = validateCodePoolInput("  AAA-1  \nBBB-2\n\nCCC-3\n", 3);
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.deepEqual(ok.codes, ["AAA-1", "BBB-2", "CCC-3"]);
    assert.equal(ok.count, 3);
  }
  assert.equal(countCodeLines(" AAA \n\n BBB \n"), 2);

  const fewer = validateCodePoolInput("AAA\nBBB", 3);
  assert.equal(fewer.ok, false);
  assert.equal(fewer.count, 2);
  if (!fewer.ok) assert.match(fewer.message, /Faltan códigos/);

  const more = validateCodePoolInput("A\nB\nC", 2);
  assert.equal(more.ok, false);
  if (!more.ok) assert.match(more.message, /de más/);

  const duplicate = validateCodePoolInput("A\nA", 2);
  assert.equal(duplicate.ok, false);
  if (!duplicate.ok) assert.match(duplicate.message, /No repitas/);

  const forbidden = validateCodePoolInput("A<script>\nB", 2);
  assert.equal(forbidden.ok, false);
  if (!forbidden.ok) assert.match(forbidden.message, /<, >/);

  const tooLong = validateCodePoolInput(`${"X".repeat(501)}\nB`, 2);
  assert.equal(tooLong.ok, false);
  if (!tooLong.ok) assert.match(tooLong.message, /500/);

  const empty = validateCodePoolInput("", 1);
  assert.equal(empty.ok, false);
  assert.equal(empty.count, 0);
});

test("S7 modal: account_pool valida quantity bloques con Correo* y Contraseña* obligatorios", () => {
  const empty = validateAccountPoolInput(
    [
      { email: "", password: "", profile: "", cutoffDate: "" },
      { email: "", password: "", profile: "", cutoffDate: "" },
    ],
    2,
  );
  assert.equal(empty.ok, false);
  if (!empty.ok) {
    assert.equal(empty.fieldErrors.length, 2);
    assert.match(empty.fieldErrors[0].email ?? "", /obligatorio/);
    assert.match(empty.fieldErrors[0].password ?? "", /obligatorio/);
  }

  const missingPassword = validateAccountPoolInput(
    [
      { email: "uno@ejemplo.com", password: "", profile: "", cutoffDate: "" },
      { email: "dos@ejemplo.com", password: "clave2", profile: "", cutoffDate: "" },
    ],
    2,
  );
  assert.equal(missingPassword.ok, false);
  if (!missingPassword.ok) {
    assert.equal(missingPassword.fieldErrors[0].password !== undefined, true);
    assert.equal(missingPassword.fieldErrors[1].password, undefined);
  }

  const ok = validateAccountPoolInput(
    [
      {
        email: "  uno@ejemplo.com ",
        password: " clave1 ",
        profile: " Infantil ",
        cutoffDate: "",
      },
      {
        email: "dos@ejemplo.com",
        password: "clave2",
        profile: "",
        cutoffDate: "15/01/2027",
      },
    ],
    2,
  );
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.accounts.length, 2);
    assert.equal(ok.accounts[0].email, "uno@ejemplo.com");
    assert.equal(ok.accounts[0].password, "clave1");
    assert.equal(ok.accounts[0].profile, "Infantil");
    assert.equal("cutoffDate" in ok.accounts[0], false);
    assert.equal(ok.accounts[1].cutoffDate, "15/01/2027");
    assert.equal("profile" in ok.accounts[1], false);
  }

  const wrongCount = validateAccountPoolInput(
    [{ email: "a@b.com", password: "x", profile: "", cutoffDate: "" }],
    2,
  );
  assert.equal(wrongCount.ok, false);
  if (!wrongCount.ok) assert.match(wrongCount.message, /no coincide/);

  const badChars = validateAccountPoolInput(
    [
      { email: "a@b.com", password: "x", profile: "<script>", cutoffDate: "" },
      { email: "c@d.com", password: "y", profile: "", cutoffDate: "" },
    ],
    2,
  );
  assert.equal(badChars.ok, false);
  if (!badChars.ok) {
    assert.equal(badChars.fieldErrors[0].profile !== undefined, true);
  }
});

test("S5/S6/S7 UI estática: burbujas, adjunto con preview, límite 4000 y reglas de cierre visibles", () => {
  const thread = read("src/features/chat/components/chat-thread.tsx");
  assert.match(thread, /data-testid="chat-avatar"/);
  assert.match(thread, /data-testid="chat-time"/);
  assert.match(thread, /data-testid="chat-date-separator"/);
  assert.match(thread, /groupMessagesByDay\(messages\)/);
  assert.match(thread, /flex-row-reverse self-end/);
  assert.match(thread, /self-center/);
  assert.match(thread, /maxLength=\{CHAT_MESSAGE_MAX_LENGTH\}/);
  assert.match(thread, /\{draft\.length\}\/\{CHAT_MESSAGE_MAX_LENGTH\}/);
  assert.match(thread, /type="file"/);
  assert.match(thread, /accept=\{CHAT_IMAGE_ACCEPT\}/);
  assert.match(thread, /data-testid="chat-image-preview"/);
  assert.match(thread, /data-testid="chat-image-remove"/);
  assert.match(thread, /URL\.createObjectURL\(file\)/);
  assert.match(thread, /validateChatImageFile\(file\)/);
  assert.match(thread, /uploadChatImage\(/);
  assert.match(thread, /image: uploaded\.attachment/);
  assert.match(thread, /imageSrc/);
  assert.match(thread, /imageWidth \?\? 640/);
  assert.equal(/data-testid="chat-delivery-badge"/.test(thread), false);
  assert.equal(/Entrega manual<\/span>/.test(thread), false);
  assert.match(thread, /chat-delivery-message/);
  assert.match(thread, /data-testid="chat-delivery-fields"/);
  assert.match(thread, /data-testid="chat-delivery-copy"/);
  assert.match(thread, /copyTextToClipboard/);
  assert.match(thread, /deliveryFieldsToRows/);
  assert.match(thread, /message\.editable/);
  assert.match(thread, /data-testid="chat-close"/);
  assert.match(thread, /data-testid="chat-close-blocked"/);
  assert.match(thread, /!isClosed && canClose/);
  assert.match(thread, /closeBlockedMessage\(closeBlockedReason\)/);
  assert.equal(/setInterval\s*\(/.test(thread), false);
  assert.equal(/dangerouslySetInnerHTML/.test(thread), false);
  assert.equal(/localStorage|sessionStorage/.test(thread), false);
});

test("S6 upload: valida metadata, firma con image-sign y manda adjunto allowlist", () => {
  const upload = read("src/features/chat/lib/upload-chat-image.ts");
  assert.match(upload, /validateImageFileMetadata/);
  assert.match(upload, /\/image-sign/);
  assert.match(upload, /uploadToCloudinaryWithVersion/);
  assert.match(upload, /CHAT_IMAGE_CONSTRAINTS/);
  assert.match(upload, /publicId: uploaded\.publicId/);
  assert.match(upload, /version: uploaded\.version/);
  assert.match(upload, /width: uploaded\.width/);
  assert.match(upload, /height: uploaded\.height/);
  assert.match(upload, /format: uploaded\.format/);
  assert.match(upload, /bytes: uploaded\.bytes/);
  assert.equal(/fetch\s*\(\s*[`"']https:\/\/api\.cloudinary/.test(upload), false);

  const helper = read("src/components/admin/image-field/upload-to-cloudinary.ts");
  assert.match(helper, /export async function uploadToCloudinaryWithVersion/);
  assert.match(helper, /if \(version === null\) throw new ImageFieldFailure/);
});

test("S7 UI estática: botón Entrega por ítem, modal code_pool/account_pool, editar y Completar entrega", () => {
  const detail = read("src/app/(admin)/admin/conversaciones/[id]/page.tsx");
  assert.match(detail, /getManualDeliveryContext/);
  assert.match(detail, /conversation\.topic === "manual_request"/);
  assert.match(detail, /<DeliveryPanel/);
  assert.match(detail, /conversationStatus=\{conversation\.status\}/);

  const panel = read("src/features/chat/components/delivery-panel.tsx");
  assert.match(panel, /\/delivery-context/);
  assert.match(panel, /\/delivery-complete/);
  assert.match(panel, /"delivery-open"/);
  assert.match(panel, /"delivery-edit"/);
  assert.match(panel, /"Editar entrega" : "Entrega"/);
  assert.match(panel, /Se entrega desde la cola de entregas/);
  assert.match(panel, /!draftable \?/);
  assert.match(panel, /data-testid="delivery-complete"/);
  assert.match(panel, /disabled=\{\s*!canComplete/);
  assert.match(panel, /data-testid="delivery-confirm"/);
  assert.match(panel, /Confirmar y completar/);
  assert.match(panel, /data-testid="delivery-error"/);
  assert.match(panel, /role="alert"/);
  assert.match(panel, /DELIVERY_ALREADY_DONE/);
  assert.match(panel, /router\.refresh\(\)/);
  assert.match(panel, /conversationClosed/);
  assert.match(panel, /otros ítems pendientes/);

  const modal = read("src/features/chat/components/delivery-modal.tsx");
  assert.match(modal, /data-testid="delivery-modal"/);
  assert.match(modal, /role="dialog"/);
  assert.match(modal, /aria-modal="true"/);
  assert.match(modal, /\/delivery-draft/);
  assert.match(modal, /Un código por línea/);
  assert.match(modal, /data-testid="delivery-code-counter"/);
  assert.match(modal, /\{codeValidation\.count\}\/\{item\.quantity\}/);
  assert.match(modal, /validateCodePoolInput\(codeText, item\.quantity\)/);
  assert.match(modal, /validateAccountPoolInput\(accounts, item\.quantity\)/);
  assert.match(modal, /item\.manualFulfillmentType === "account_pool"/);
  assert.match(modal, /data-testid="delivery-account-block"/);
  assert.match(modal, /Array\.from\(\{ length: item\.quantity \}/);
  assert.match(modal, /Correo \*/);
  assert.match(modal, /Contraseña \*/);
  assert.match(modal, /Perfil \(opcional\)/);
  assert.match(modal, /Fecha de corte \(opcional\)/);
  assert.match(modal, /deliveryApiErrorMessage/);
  assert.match(modal, /data-testid="delivery-modal-error"/);
  assert.match(modal, /data-testid="delivery-submit"/);
  assert.match(modal, /orderItemId: item\.orderItemId/);
  assert.match(modal, /codes: checked\.codes/);
  assert.match(modal, /accounts: checked\.accounts/);
  assert.match(modal, /event\.key === "Escape"/);
});

test("S5 UI estática: bandeja con filtros server-side y cierre condicionado a canClose", () => {
  const list = read("src/features/chat/components/admin-conversations-list.tsx");
  assert.match(list, /method="get"/);
  assert.match(list, /name="status"/);
  assert.match(list, /name="topic"/);
  assert.match(list, /name="q"/);
  assert.match(list, /Abiertas/);
  assert.match(list, /Cerradas/);
  assert.match(list, /Todas/);
  assert.match(list, /chatTopicLabel\(topic\)/);
  const labels = read("src/features/cuenta/lib/status-labels.ts");
  assert.match(labels, /Consulta general/);
  assert.match(labels, /Problema con un pedido/);
  assert.match(labels, /Entrega manual/);
  assert.match(list, /request\.status === "open" && request\.canClose/);
  assert.match(list, /closeBlockedMessage\(request\.closeBlockedReason\)/);
  assert.match(list, /data-testid="admin-conversacion-cierre-bloqueado"/);
  assert.match(list, /data-testid="admin-conversaciones-reglas"/);
  assert.match(list, /Reglas de cierre/);
  assert.match(list, /chatApiErrorMessage/);
  assert.match(list, /formatShortDateTime/);
  assert.match(list, /admin-conversacion-abrir/);
  assert.match(list, /Anterior/);
  assert.match(list, /Siguiente/);
  assert.equal(/localStorage|sessionStorage/.test(list), false);

  const page = read("src/app/(admin)/admin/conversaciones/page.tsx");
  assert.match(page, /La consulta general/);
  assert.match(page, /solo lo cierra un admin/);
  assert.match(page, /se cierra automáticamente al completar la entrega/);
});

test("S5/S6/S7 higiene: sin setInterval, sin HTML inseguro, sin storage, sin hex ni librerías de íconos externas", () => {
  for (const file of UI_FILES) {
    const content = read(file);
    assert.equal(/\bsetInterval\s*\(/.test(content), false, `${file}: setInterval`);
    assert.equal(/dangerouslySetInnerHTML/.test(content), false, `${file}: html inseguro`);
    assert.equal(/localStorage|sessionStorage/.test(content), false, `${file}: storage`);
    assert.equal(
      /lucide-react|react-icons|heroicons/.test(content),
      false,
      `${file}: iconos externos`,
    );
    assert.equal(/#[0-9a-fA-F]{6}\b/.test(content), false, `${file}: hex literal`);
    assert.equal(/:\s*any\b|\bas\s+any\b/.test(content), false, `${file}: any`);
    assert.equal(
      /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(content),
      false,
      `${file}: emoji`,
    );
  }
});
