/** Tipos puros de solicitudes (chat). Sin pg/next/server-only. */

export type ChatTopic = "manual_request" | "order_issue" | "general";

export type ChatStatus = "open" | "closed";

export type ChatAction = "create_request" | "refund_request" | "close_request";

export type RefundStatus = "requested" | "done" | "rejected";

export type ChatCloseBlockedReason = "closed" | "admin_only" | "manual_request_auto";

export type ChatConversationDTO = {
  id: string;
  topic: ChatTopic;
  status: ChatStatus;
  note: string | null;
  createdAt: string;
  closedAt: string | null;
  lastMessageAt: string | null;
  /** Derivado de topic/status/rol: la UI no recalcula reglas de cierre. */
  canClose: boolean;
  closeBlockedReason: ChatCloseBlockedReason | null;
};

export type ChatRefundDTO = {
  id: string;
  status: RefundStatus;
  amountBob: string;
  /** `null` for refunds closed before the USD conversion. */
  amountUsd: string | null;
  destination: "wallet" | "original_method";
  processedAt: string | null;
};

export type ChatRequestDTO = ChatConversationDTO & {
  refund: ChatRefundDTO | null;
};

export type ChatAdminRequestDTO = ChatRequestDTO & {
  clientEmail: string | null;
  clientAnonymized: boolean;
  /**
   * Quién cerró (AC-C18). Vive SOLO en la bandeja admin: el DTO de cliente sigue
   * con su allowlist intacta (el cliente ve "cerrada", no el actor).
   */
  closedByType: "customer" | "admin" | "system" | null;
  /** Email del actor que cerró; `NULL` para invitado o resolución automática. */
  closedByEmail: string | null;
  closedByAnonymized: boolean;
  orderCode: string | null;
  requestedAt: string;
};

/** Filtros exactos de la bandeja de soporte (AC-SOP-03/04). */
export type AdminConversationFilters = {
  status?: ChatStatus | null;
  topic?: ChatTopic | null;
  q?: string | null;
};

export type ChatMessageSenderType = "customer" | "admin" | "system";

export type ChatMessageKind = "text" | "image" | "delivery";

export type ChatDeliveryAccount = {
  email: string;
  password: string;
  profile?: string;
  cutoffDate?: string;
};

export type ChatDeliveryField = {
  label: string;
  value: string;
};

export type ChatDeliveryFields =
  | { kind: "code_pool"; codes: string[] }
  | { kind: "account_pool"; accounts: ChatDeliveryAccount[] }
  | { kind: "fields"; fields: ChatDeliveryField[] };

export type ChatDeliveryDraftDTO = {
  messageId: string;
  fields: ChatDeliveryFields;
  updatedAt: string | null;
};

/**
 * DTO allowlist de mensaje: sin `sender_user_id`, tokens, emails de terceros ni
 * `image_public_id`. `deliveryFields` viaja al admin y al participante del hilo
 * (cliente/invitado) para renderizar los campos estructurados de la entrega.
 * `editable` solo es true para el admin sobre el mensaje `delivery` de un ítem
 * aún `awaiting_manual` con la conversación abierta.
 */
export type ChatMessageDTO = {
  id: string;
  kind: ChatMessageKind;
  senderType: ChatMessageSenderType;
  body: string;
  createdAt: string;
  editedAt: string | null;
  readAt: string | null;
  imageSrc: string | null;
  imageWidth: number | null;
  imageHeight: number | null;
  imageFormat: string | null;
  orderItemId: string | null;
  deliveryFields: ChatDeliveryFields | null;
  editable: boolean;
};

/** Página de mensajes: `items` siempre en orden cronológico ascendente. */
export type ChatMessagesPageDTO = {
  items: ChatMessageDTO[];
  nextCursor: string | null;
  hasMore: boolean;
};

export type ChatViewer =
  | { kind: "user"; userId: string; role: "customer" | "reseller" | "admin" }
  | { kind: "guest"; token: string | null }
  | { kind: "none" };

export type ChatDeliveryContextItemDTO = {
  orderItemId: string;
  productTitle: string;
  variantName: string;
  manualFulfillmentType: "code_pool" | "account_pool" | "manual_topup" | null;
  quantity: number;
  hasDraft: boolean;
  draft: ChatDeliveryDraftDTO | null;
  canComplete: boolean;
};

export type ChatDeliveryContextDTO = {
  conversationId: string;
  orderId: string;
  items: ChatDeliveryContextItemDTO[];
};
