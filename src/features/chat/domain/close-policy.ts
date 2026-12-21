import type { ChatCloseBlockedReason, ChatStatus, ChatTopic } from "./types";

export type ClosePolicy = {
  canClose: boolean;
  blockedReason: ChatCloseBlockedReason | null;
};

/**
 * Reglas de cierre por tema/estado/rol (S5). Una única fuente para backend
 * (closeRequest) y DTO (`canClose`/`closeBlockedReason`) para la UI.
 * - general: cliente dueño o admin; también auto-cierre 24 h.
 * - order_issue: solo admin.
 * - manual_request: nadie manualmente; cierra closeOnResolve al completar.
 */
export function closePolicy(input: {
  topic: ChatTopic;
  status: ChatStatus;
  isAdmin: boolean;
}): ClosePolicy {
  if (input.status !== "open") {
    return { canClose: false, blockedReason: "closed" };
  }
  if (input.topic === "manual_request") {
    return { canClose: false, blockedReason: "manual_request_auto" };
  }
  if (input.topic === "order_issue" && !input.isAdmin) {
    return { canClose: false, blockedReason: "admin_only" };
  }
  return { canClose: true, blockedReason: null };
}
