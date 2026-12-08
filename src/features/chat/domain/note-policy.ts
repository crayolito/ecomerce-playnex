import { CHAT_NOTE_INVALID } from "../../../lib/errors/codes";

export const NOTE_MAX_LENGTH = 280;
const CONTROL_CHARS = /[\u0000-\u001F\u007F]/;

export type NoteResult =
  | { ok: true; note: string | null }
  | { ok: false; code: typeof CHAT_NOTE_INVALID };

/**
 * Nota corta opcional (AC-C6): trim + NFC, 1..280, sin `<`/`>` ni controles.
 * `null`/`undefined` ⇒ sin nota. Se guarda como texto plano, nunca HTML.
 */
export function normalizeNote(raw: unknown): NoteResult {
  if (raw === null || raw === undefined) return { ok: true, note: null };
  if (typeof raw !== "string") return { ok: false, code: CHAT_NOTE_INVALID };
  const note = raw.normalize("NFC").trim();
  if (note.length < 1 || note.length > NOTE_MAX_LENGTH) {
    return { ok: false, code: CHAT_NOTE_INVALID };
  }
  if (note.includes("<") || note.includes(">") || CONTROL_CHARS.test(note)) {
    return { ok: false, code: CHAT_NOTE_INVALID };
  }
  return { ok: true, note };
}
