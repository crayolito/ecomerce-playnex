import {
  CHAT_GENERAL_REQUIRES_SESSION,
  CHAT_TOPIC_INVALID,
} from "../../../lib/errors/codes";
import type { ChatTopic } from "./types";

export const CHAT_TOPICS: readonly ChatTopic[] = [
  "manual_request",
  "order_issue",
  "general",
];

export function isChatTopic(value: unknown): value is ChatTopic {
  return typeof value === "string" && (CHAT_TOPICS as readonly string[]).includes(value);
}

export type TopicDecision =
  | { ok: true }
  | { ok: false; code: typeof CHAT_TOPIC_INVALID | typeof CHAT_GENERAL_REQUIRES_SESSION };

const MANUAL_REQUEST_BLOCKED_ORDER_STATUSES: ReadonlySet<string> = new Set([
  "completed",
  "cancelled",
  "expired",
  "refunded",
]);

/**
 * Reglas de tema (AC-C4/AC-C5 + S5/S7), puras:
 * - `general` exige sesión (nunca para invitado).
 * - `order_issue` exige pedido (la autorización del pedido la valida el caller).
 * - `manual_request` es por pedido: exige pedido no terminal y al menos un ítem
 *   `awaiting_manual` en ese pedido (de cualquier tipo manual).
 */
export function validateTopic(input: {
  topic: unknown;
  hasSession: boolean;
  orderStatus: string | null;
  hasAwaitingManual: boolean;
}): TopicDecision {
  if (!isChatTopic(input.topic)) return { ok: false, code: CHAT_TOPIC_INVALID };
  if (input.topic === "general") {
    if (!input.hasSession) return { ok: false, code: CHAT_GENERAL_REQUIRES_SESSION };
    return { ok: true };
  }
  if (input.topic === "manual_request") {
    if (input.orderStatus !== null && MANUAL_REQUEST_BLOCKED_ORDER_STATUSES.has(input.orderStatus)) {
      return { ok: false, code: CHAT_TOPIC_INVALID };
    }
    if (!input.hasAwaitingManual) {
      return { ok: false, code: CHAT_TOPIC_INVALID };
    }
  }
  return { ok: true };
}
