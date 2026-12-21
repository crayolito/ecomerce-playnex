import type {
  ChatCloseBlockedReason,
  ChatDeliveryAccount,
  ChatMessageDTO,
  ChatMessageSenderType,
} from "../domain/types";

export type ChatViewerRole = "admin" | "customer" | "guest";

export const CHAT_MESSAGE_MAX_LENGTH = 4000;
export const CHAT_IMAGE_MAX_BYTES = 5 * 1024 * 1024;
export const CHAT_IMAGE_ALLOWED_FORMATS = ["jpg", "png", "webp"] as const;
export const CHAT_IMAGE_ACCEPT = "image/jpeg,image/png,image/webp";

export const DELIVERY_CODE_MAX_LENGTH = 500;
export const DELIVERY_ACCOUNT_EMAIL_MAX_LENGTH = 254;
export const DELIVERY_ACCOUNT_PASSWORD_MAX_LENGTH = 500;
export const DELIVERY_ACCOUNT_PROFILE_MAX_LENGTH = 200;
export const DELIVERY_ACCOUNT_CUTOFF_MAX_LENGTH = 100;

export const CHAT_TEXT_VALIDATION_MESSAGE =
  "El mensaje debe tener entre 1 y 4000 caracteres, sin HTML.";

const FORBIDDEN_TEXT_RE = /[<>]|[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;

export function senderLabel(
  senderType: ChatMessageSenderType,
  viewerRole: ChatViewerRole,
): string {
  if (senderType === "system") return "Sistema";
  if (senderType === "admin") return "Soporte";
  return viewerRole === "admin" ? "Cliente" : "Vos";
}

export function senderInitials(senderType: ChatMessageSenderType): string {
  if (senderType === "system") return "S";
  if (senderType === "admin") return "SO";
  return "CL";
}

export function isOwnMessage(
  message: Pick<ChatMessageDTO, "senderType">,
  viewerRole: ChatViewerRole,
): boolean {
  if (message.senderType === "system") return false;
  if (viewerRole === "admin") return message.senderType === "admin";
  return message.senderType === "customer";
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

export function formatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

export function dayKey(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "invalid";
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function startOfLocalDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

export function formatDayLabel(iso: string, now: Date = new Date()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const diffDays = Math.round(
    (startOfLocalDay(now).getTime() - startOfLocalDay(date).getTime()) / 86_400_000,
  );
  if (diffDays === 0) return "Hoy";
  if (diffDays === 1) return "Ayer";
  const options: Intl.DateTimeFormatOptions =
    date.getFullYear() === now.getFullYear()
      ? { day: "numeric", month: "long" }
      : { day: "numeric", month: "long", year: "numeric" };
  return new Intl.DateTimeFormat("es-BO", options).format(date);
}

export function formatShortDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const day = new Intl.DateTimeFormat("es-BO", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(date);
  return `${day} · ${formatTime(iso)}`;
}

export type ChatDayGroup = {
  key: string;
  label: string;
  items: ChatMessageDTO[];
};

/** Agrupa mensajes (ya ordenados) por día local para los separadores del hilo. */
export function groupMessagesByDay(
  messages: readonly ChatMessageDTO[],
  now: Date = new Date(),
): ChatDayGroup[] {
  const groups: ChatDayGroup[] = [];
  for (const message of messages) {
    const key = dayKey(message.createdAt);
    const last = groups[groups.length - 1];
    if (last && last.key === key) {
      last.items.push(message);
    } else {
      groups.push({
        key,
        label: formatDayLabel(message.createdAt, now),
        items: [message],
      });
    }
  }
  return groups;
}

export function closeBlockedMessage(
  reason: ChatCloseBlockedReason | null | undefined,
): string | null {
  switch (reason) {
    case "closed":
      return "La conversación está cerrada: el hilo es solo lectura.";
    case "admin_only":
      return "Solo un administrador puede cerrar esta conversación.";
    case "manual_request_auto":
      return "Se cierra automáticamente al completar la entrega.";
    default:
      return null;
  }
}

function cleanDetail(detail: string | null | undefined): string | null {
  if (typeof detail !== "string") return null;
  const trimmed = detail.trim();
  if (trimmed.length === 0 || trimmed.length > 300) return null;
  return trimmed;
}

/**
 * Copy de error para el chat (frontend). Traduce códigos de contrato a copy
 * propio; si el código es desconocido usa un `detail` presentable o el fallback
 * genérico, nunca el código crudo.
 */
export function chatApiErrorMessage(
  code?: string | null,
  detail?: string | null,
): string {
  switch (code) {
    case "CHAT_CONVERSATION_CLOSED":
      return "La solicitud está cerrada: el hilo es solo lectura.";
    case "CHAT_RATE_LIMITED":
      return "Demasiados mensajes seguidos. Espera unos instantes.";
    case "CHAT_NOT_PARTICIPANT":
      return "No tienes permiso para escribir en este hilo.";
    case "CHAT_GENERAL_REQUIRES_SESSION":
      return "Necesitas iniciar sesión para participar en este hilo.";
    case "CHAT_NOTE_INVALID":
      return "La nota debe tener entre 1 y 280 caracteres.";
    case "CHAT_CLOSE_ADMIN_ONLY":
      return "Solo un administrador puede cerrar esta conversación.";
    case "CHAT_CLOSE_NOT_ALLOWED":
      return "Esta conversación se cierra automáticamente al completar la entrega.";
    case "CHAT_TOPIC_INVALID":
      return "Esta acción no está disponible para este tipo de conversación.";
    case "CHAT_IMAGE_INVALID":
      return "La imagen adjunta no es válida. Usa JPG, PNG o WebP de hasta 5 MB.";
    case "CHAT_ORDER_ACCESS_DENIED":
      return "No pudimos validar el acceso a este pedido.";
    case "CHAT_CONVERSATION_NOT_FOUND":
      return "No encontramos esta conversación.";
    case "IMAGE_UPLOAD_NOT_CONFIGURED":
      return "La subida de imágenes no está configurada.";
    case "IMAGE_TOO_LARGE":
      return "La imagen supera los 5 MB permitidos.";
    case "IMAGE_TYPE_NOT_ALLOWED":
      return "Solo se permiten imágenes JPG, PNG o WebP.";
    case "IMAGE_UPLOAD_FAILED":
      return "No se pudo subir la imagen. Intenta de nuevo.";
    case "IMAGE_SIGNATURE_INVALID":
    case "IMAGE_SERVER_ERROR":
      return "No pudimos firmar la subida de la imagen. Intenta de nuevo.";
    case "VALIDATION_FAILED":
      return "Revisa los datos ingresados: hay campos inválidos o incompletos.";
    default:
      return (
        cleanDetail(detail) ??
        "No pudimos completar la acción. Revisa tu conexión e intenta de nuevo."
      );
  }
}

export function deliveryApiErrorMessage(
  code?: string | null,
  detail?: string | null,
): string {
  switch (code) {
    case "DELIVERY_ALREADY_DONE":
      return "Esta entrega ya fue completada. Actualiza la conversación para ver el estado.";
    case "DELIVERY_DRAFT_MISSING":
      return "Primero envía el mensaje de entrega antes de completar.";
    case "DELIVERY_DRAFT_INVALID":
      return "El contenido de la entrega no es válido. Revisa la cantidad y el formato.";
    case "DELIVERY_CONTENT_INVALID":
      return "El contenido de la entrega no es válido. Edita la entrega e intenta de nuevo.";
    case "DELIVERY_ITEM_NOT_MANUAL":
      return "Este ítem ya no está pendiente de entrega manual.";
    case "CHAT_CONVERSATION_CLOSED":
      return "La conversación está cerrada: no se puede modificar la entrega.";
    case "CHAT_TOPIC_INVALID":
      return "Esta conversación no corresponde a una entrega manual.";
    case "CHAT_RATE_LIMITED":
      return "Demasiadas acciones seguidas. Espera unos instantes.";
    case "CHAT_NOT_PARTICIPANT":
      return "No tienes permiso para gestionar esta entrega.";
    case "VALIDATION_FAILED":
      return "Revisa los datos de la entrega e intenta de nuevo.";
    default:
      return chatApiErrorMessage(code, detail);
  }
}

export function deliveryTypeLabel(
  type: "code_pool" | "account_pool" | "manual_topup" | null,
): string {
  switch (type) {
    case "code_pool":
      return "Código";
    case "account_pool":
      return "Cuenta streaming";
    case "manual_topup":
      return "Recarga manual";
    default:
      return "Entrega manual";
  }
}

function cleanField(
  raw: string,
  max: number,
  required: boolean,
): { ok: true; value: string } | { ok: false; reason: "required" | "max" | "chars" } {
  const value = raw.trim();
  if (value.length === 0) {
    if (required) return { ok: false, reason: "required" };
    return { ok: true, value: "" };
  }
  if (value.length > max) return { ok: false, reason: "max" };
  if (FORBIDDEN_TEXT_RE.test(value)) return { ok: false, reason: "chars" };
  return { ok: true, value };
}

export function countCodeLines(raw: string): number {
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0).length;
}

export type CodePoolValidation =
  | { ok: true; codes: string[]; count: number }
  | { ok: false; count: number; message: string };

/**
 * Validación cliente de `code_pool`: líneas trim no vacías, exactamente
 * `quantity`, sin duplicados y sin `<`/`>`/controles (mismo criterio que
 * `normalizeCodePool`; el servidor sigue siendo la autoridad).
 */
export function validateCodePoolInput(
  raw: string,
  quantity: number,
): CodePoolValidation {
  const lines = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  const count = lines.length;
  if (!Number.isInteger(quantity) || quantity < 1) {
    return { ok: false, count, message: "La cantidad del ítem no es válida." };
  }
  if (count !== quantity) {
    const expected = `${quantity} ${quantity === 1 ? "código" : "códigos"}`;
    return {
      ok: false,
      count,
      message:
        count < quantity
          ? `Faltan códigos: ingresa exactamente ${expected}, uno por línea.`
          : `Hay códigos de más: ingresa exactamente ${expected}, uno por línea.`,
    };
  }
  const seen = new Set<string>();
  for (const line of lines) {
    if (line.length > DELIVERY_CODE_MAX_LENGTH) {
      return {
        ok: false,
        count,
        message: `Cada código puede tener hasta ${DELIVERY_CODE_MAX_LENGTH} caracteres.`,
      };
    }
    if (FORBIDDEN_TEXT_RE.test(line)) {
      return {
        ok: false,
        count,
        message: "Los códigos no pueden incluir <, > ni caracteres de control.",
      };
    }
    if (seen.has(line)) {
      return {
        ok: false,
        count,
        message: "No repitas códigos: cada uno debe ser distinto.",
      };
    }
    seen.add(line);
  }
  return { ok: true, codes: lines, count };
}

export type AccountDraftInput = {
  email: string;
  password: string;
  profile: string;
  cutoffDate: string;
};

export type AccountFieldErrors = {
  email?: string;
  password?: string;
  profile?: string;
  cutoffDate?: string;
};

export type AccountPoolValidation =
  | { ok: true; accounts: ChatDeliveryAccount[] }
  | { ok: false; message: string; fieldErrors: AccountFieldErrors[] };

export function emptyAccountDraft(): AccountDraftInput {
  return { email: "", password: "", profile: "", cutoffDate: "" };
}

export function accountDraftsFromFields(
  fields: ChatDeliveryAccount[],
  quantity: number,
): AccountDraftInput[] {
  const out: AccountDraftInput[] = [];
  for (let index = 0; index < quantity; index += 1) {
    const account = fields[index];
    out.push(
      account
        ? {
            email: account.email,
            password: account.password,
            profile: account.profile ?? "",
            cutoffDate: account.cutoffDate ?? "",
          }
        : emptyAccountDraft(),
    );
  }
  return out;
}

function fieldErrorCopy(
  reason: "required" | "max" | "chars",
  label: string,
  max: number,
): string {
  if (reason === "required") return `${label} es obligatorio.`;
  if (reason === "max") return `Máximo ${max} caracteres.`;
  return "No puede incluir <, > ni caracteres de control.";
}

/** Validación cliente de `account_pool`: `quantity` bloques con Correo y Contraseña obligatorios. */
export function validateAccountPoolInput(
  drafts: readonly AccountDraftInput[],
  quantity: number,
): AccountPoolValidation {
  if (!Number.isInteger(quantity) || quantity < 1 || drafts.length !== quantity) {
    return {
      ok: false,
      message: "La cantidad de cuentas no coincide con la cantidad del ítem.",
      fieldErrors: [],
    };
  }
  const accounts: ChatDeliveryAccount[] = [];
  const fieldErrors: AccountFieldErrors[] = [];
  let hasErrors = false;
  for (const draft of drafts) {
    const errors: AccountFieldErrors = {};
    const email = cleanField(draft.email, DELIVERY_ACCOUNT_EMAIL_MAX_LENGTH, true);
    if (!email.ok) {
      errors.email = fieldErrorCopy(email.reason, "El correo", DELIVERY_ACCOUNT_EMAIL_MAX_LENGTH);
    }
    const password = cleanField(
      draft.password,
      DELIVERY_ACCOUNT_PASSWORD_MAX_LENGTH,
      true,
    );
    if (!password.ok) {
      errors.password = fieldErrorCopy(
        password.reason,
        "La contraseña",
        DELIVERY_ACCOUNT_PASSWORD_MAX_LENGTH,
      );
    }
    const profile = cleanField(draft.profile, DELIVERY_ACCOUNT_PROFILE_MAX_LENGTH, false);
    if (!profile.ok) {
      errors.profile = fieldErrorCopy(
        profile.reason,
        "El perfil",
        DELIVERY_ACCOUNT_PROFILE_MAX_LENGTH,
      );
    }
    const cutoffDate = cleanField(
      draft.cutoffDate,
      DELIVERY_ACCOUNT_CUTOFF_MAX_LENGTH,
      false,
    );
    if (!cutoffDate.ok) {
      errors.cutoffDate = fieldErrorCopy(
        cutoffDate.reason,
        "La fecha de corte",
        DELIVERY_ACCOUNT_CUTOFF_MAX_LENGTH,
      );
    }
    if (
      Object.keys(errors).length > 0 ||
      !email.ok ||
      !password.ok ||
      !profile.ok ||
      !cutoffDate.ok
    ) {
      hasErrors = true;
      fieldErrors.push(errors);
      continue;
    }
    fieldErrors.push({});
    accounts.push({
      email: email.value,
      password: password.value,
      ...(profile.value ? { profile: profile.value } : {}),
      ...(cutoffDate.value ? { cutoffDate: cutoffDate.value } : {}),
    });
  }
  if (hasErrors) {
    return {
      ok: false,
      message: "Revisa los campos marcados antes de enviar la entrega.",
      fieldErrors,
    };
  }
  return { ok: true, accounts };
}
