import { VALIDATION_FAILED } from "../../../lib/errors/codes";

export const MESSAGE_MAX_LENGTH = 4000;

/** Controles permitidos: salto de línea y tabulación. El resto se rechaza. */
const FORBIDDEN_CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;

export type MessageBodyResult =
  | { ok: true; body: string }
  | { ok: false; code: typeof VALIDATION_FAILED };

/**
 * Normaliza un mensaje de chat como texto plano: NFC, saltos CRLF→LF, trim,
 * 1..4000 caracteres, sin `<`/`>` ni controles. El render React escapa el texto;
 * nunca se interpreta como HTML.
 */
export function normalizeMessageBody(raw: unknown): MessageBodyResult {
  if (typeof raw !== "string") return { ok: false, code: VALIDATION_FAILED };
  const body = raw
    .normalize("NFC")
    .replace(/\r\n?/g, "\n")
    .trim();
  if (body.length < 1 || body.length > MESSAGE_MAX_LENGTH) {
    return { ok: false, code: VALIDATION_FAILED };
  }
  if (
    body.includes("<") ||
    body.includes(">") ||
    FORBIDDEN_CONTROL_CHARS.test(body)
  ) {
    return { ok: false, code: VALIDATION_FAILED };
  }
  return { ok: true, body };
}


/**
 * Caption de una imagen: mismo saneamiento que el texto plano, pero admite
 * vacío (0..4000). `null`/`undefined` ⇒ caption vacío.
 */
export function normalizeImageCaption(raw: unknown): MessageBodyResult {
  if (raw === null || raw === undefined) return { ok: true, body: "" };
  if (typeof raw !== "string") return { ok: false, code: VALIDATION_FAILED };
  const body = raw
    .normalize("NFC")
    .replace(/\r\n?/g, "\n")
    .trim();
  if (body.length > MESSAGE_MAX_LENGTH) {
    return { ok: false, code: VALIDATION_FAILED };
  }
  if (
    body.includes("<") ||
    body.includes(">") ||
    FORBIDDEN_CONTROL_CHARS.test(body)
  ) {
    return { ok: false, code: VALIDATION_FAILED };
  }
  return { ok: true, body };
}
