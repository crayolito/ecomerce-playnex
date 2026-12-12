/** Tipos puros de solicitudes (chat). Sin pg/next/server-only. */

export type ChatTopic = "manual_request" | "order_issue" | "general";

export type ChatStatus = "open" | "closed";

export type ChatAction = "create_request" | "refund_request" | "close_request";

export type RefundStatus = "requested" | "done" | "rejected";

export type ChatConversationDTO = {
  id: string;
  topic: ChatTopic;
  status: ChatStatus;
  note: string | null;
  createdAt: string;
  closedAt: string | null;
};

export type ChatRefundDTO = {
  id: string;
  status: RefundStatus;
  amountBob: string;
  destination: "wallet" | "original_method";
  processedAt: string | null;
};

export type ChatRequestDTO = ChatConversationDTO & {
  refund: ChatRefundDTO | null;
};

export type ChatAdminRequestDTO = ChatRequestDTO & {
  clientEmail: string | null;
  /**
   * Quién cerró (AC-C18). Vive SOLO en la bandeja admin: el DTO de cliente sigue
   * con su allowlist intacta (el cliente ve "cerrada", no el actor).
   */
  closedByType: "customer" | "admin" | "system" | null;
  /** Email del actor que cerró; `NULL` para invitado o resolución automática. */
  closedByEmail: string | null;
  orderCode: string | null;
  orderItemId: string | null;
  requestedAt: string;
};

export type ChatViewer =
  | { kind: "user"; userId: string; role: "customer" | "reseller" | "admin" }
  | { kind: "guest"; token: string | null }
  | { kind: "none" };
