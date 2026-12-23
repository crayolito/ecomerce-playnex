import { z } from "zod";

export const FRAUD_QUEUE_DEFAULT_LIMIT = 20;
export const FRAUD_QUEUE_MAX_LIMIT = 50;

/** Entrada de paginación server-side (cursor opaco + límite acotado). */
export const fraudQueuePageInputSchema = z
  .object({
    cursor: z.string().trim().min(1).max(256).optional(),
    limit: z.number().int().min(1).max(FRAUD_QUEUE_MAX_LIMIT).optional(),
  })
  .strict();

export type FraudQueuePageInput = z.output<typeof fraudQueuePageInputSchema>;

export type QueueCursor = {
  createdAt: string;
  id: string;
};

const CURSOR_BASE64_RE = /^[A-Za-z0-9_-]+$/;
const CURSOR_CREATED_AT_RE =
  /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}(?::?\d{2})?)?$/;
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Cursor opaco keyset `(created_at, id)`. No expone IDs ni fechas en claro. */
export function encodeQueueCursor(cursor: QueueCursor): string {
  return Buffer.from(`${cursor.createdAt}|${cursor.id}`, "utf8").toString("base64url");
}

/** Devuelve `null` si el cursor fue manipulado o no tiene el formato esperado. */
export function decodeQueueCursor(raw: string): QueueCursor | null {
  if (!CURSOR_BASE64_RE.test(raw)) return null;
  let decoded: string;
  try {
    decoded = Buffer.from(raw, "base64url").toString("utf8");
  } catch {
    return null;
  }
  const separator = decoded.lastIndexOf("|");
  if (separator <= 0) return null;
  const createdAt = decoded.slice(0, separator);
  const id = decoded.slice(separator + 1);
  if (!CURSOR_CREATED_AT_RE.test(createdAt) || !UUID_RE.test(id)) return null;
  return { createdAt, id };
}
