/** Cursor keyset de mensajes: `created_at|id` (id bigint como texto). */
export type MessageCursor = {
  createdAt: string;
  id: string;
};

const ID_RE = /^\d{1,19}$/;

export function encodeMessageCursor(input: MessageCursor): string {
  return `${input.createdAt}|${input.id}`;
}

export function decodeMessageCursor(raw: unknown): MessageCursor | null {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > 100) return null;
  const separator = raw.indexOf("|");
  if (separator <= 0 || separator !== raw.lastIndexOf("|")) return null;
  const createdAt = raw.slice(0, separator);
  const id = raw.slice(separator + 1);
  if (Number.isNaN(Date.parse(createdAt)) || !ID_RE.test(id)) return null;
  return { createdAt, id };
}
