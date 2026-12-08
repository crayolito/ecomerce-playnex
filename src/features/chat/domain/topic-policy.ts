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

/**
 * Reglas de tema (AC-C4/AC-C5), puras:
 * - `general` exige sesión (nunca para invitado).
 * - `order_issue` exige pedido (la autorización del pedido la valida el caller).
 * - `manual_request` exige ítem `awaiting_manual` y pedido no `completed`.
 */
export function validateTopic(input: {
  topic: unknown;
  hasSession: boolean;
  orderStatus: string | null;
  itemStatus: string | null;
}): TopicDecision {
  if (!isChatTopic(input.topic)) return { ok: false, code: CHAT_TOPIC_INVALID };
  if (input.topic === "general") {
    if (!input.hasSession) return { ok: false, code: CHAT_GENERAL_REQUIRES_SESSION };
    return { ok: true };
  }
  if (input.topic === "manual_request") {
    if (input.orderStatus === "completed") return { ok: false, code: CHAT_TOPIC_INVALID };
    if (input.itemStatus !== "awaiting_manual") {
      return { ok: false, code: CHAT_TOPIC_INVALID };
    }
  }
  return { ok: true };
}
