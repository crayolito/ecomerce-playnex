import type { ChatAction } from "./types";

/** Catálogo CERRADO de acciones (design §2.6): no hay texto libre ni mensajes. */
export const CHAT_ACTIONS: readonly ChatAction[] = [
  "create_request",
  "refund_request",
  "close_request",
];

export function isChatAction(value: unknown): value is ChatAction {
  return typeof value === "string" && (CHAT_ACTIONS as readonly string[]).includes(value);
}
