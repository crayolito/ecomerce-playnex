import {
  CHAT_CONVERSATION_NOT_FOUND,
  CHAT_NOT_PARTICIPANT,
  CHAT_ORDER_ACCESS_DENIED,
} from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import type { Queryable } from "../../entrega/data/db";
import { hashOpaqueToken } from "../../../lib/tokens/opaque-token";
import {
  countForAdmin,
  findConversationById,
  findOrderForChatByTokenHash,
  listByOrderId,
  listByUser,
  listForAdmin,
  type ConversationWithRefundRow,
} from "../data/conversations";
import { canAccessConversation, isAdminViewer } from "./access";
import type {
  AdminConversationFilters,
  ChatAdminRequestDTO,
  ChatRequestDTO,
  ChatStatus,
  ChatTopic,
  ChatViewer,
} from "../domain/types";
import { toChatAdminRequestDTO, toChatRequestDTO } from "./dto";

export async function getRequest(
  db: Queryable,
  input: { conversationId: string; viewer: ChatViewer },
): Promise<ChatRequestDTO> {
  const row = await findConversationById(db, input.conversationId);
  if (!row) throw new BusinessError(CHAT_CONVERSATION_NOT_FOUND);
  if (!(await canAccessConversation(db, row, input.viewer))) {
    throw new BusinessError(CHAT_NOT_PARTICIPANT);
  }
  return toChatRequestDTO(row, isAdminViewer(input.viewer));
}

export async function listRequests(
  db: Queryable,
  input: {
    viewer: ChatViewer;
    limit?: number;
    offset?: number;
  },
): Promise<ChatRequestDTO[]> {
  const limit = Math.min(Math.max(input.limit ?? 20, 1), 50);
  const offset = Math.max(input.offset ?? 0, 0);

  if (input.viewer.kind === "user") {
    const rows = await listByUser(db, input.viewer.userId, { limit, offset });
    return rows.map((row) => toChatRequestDTO(row));
  }
  if (input.viewer.kind === "guest" && input.viewer.token) {
    const order = await findOrderForChatByTokenHash(
      db,
      hashOpaqueToken(input.viewer.token),
    );
    if (!order) throw new BusinessError(CHAT_ORDER_ACCESS_DENIED);
    const rows = await listByOrderId(db, order.id, { limit, offset });
    return rows.map((row) => toChatRequestDTO(row));
  }
  throw new BusinessError(CHAT_ORDER_ACCESS_DENIED);
}

export type AdminRequestsInput = {
  viewer: ChatViewer;
  limit?: number;
  offset?: number;
  filters?: AdminConversationFilters;
  status?: ChatStatus;
  topic?: ChatTopic;
  q?: string;
};

export type AdminRequestsPage = {
  items: ChatAdminRequestDTO[];
  total: number;
};

function resolveAdminFilters(input: AdminRequestsInput): AdminConversationFilters {
  const q = input.q ?? input.filters?.q ?? "";
  return {
    status: input.status ?? input.filters?.status ?? null,
    topic: input.topic ?? input.filters?.topic ?? null,
    q: q.trim(),
  };
}

/** Bandeja admin paginada con filtros exactos y total (sin contenido ni tokens). */
export async function listAdminRequestsPage(
  db: Queryable,
  input: AdminRequestsInput,
): Promise<AdminRequestsPage> {
  if (input.viewer.kind !== "user" || input.viewer.role !== "admin") {
    throw new BusinessError(CHAT_NOT_PARTICIPANT);
  }
  const limit = Math.min(Math.max(input.limit ?? 20, 1), 50);
  const offset = Math.max(input.offset ?? 0, 0);
  const filters = resolveAdminFilters(input);
  const [rows, total] = await Promise.all([
    listForAdmin(db, { limit, offset, filters }),
    countForAdmin(db, filters),
  ]);
  const items: ChatAdminRequestDTO[] = rows.map((row: ConversationWithRefundRow) =>
    toChatAdminRequestDTO(row),
  );
  return { items, total };
}

/** Compatibilidad: devuelve solo `items` (T1). */
export async function listAdminRequests(
  db: Queryable,
  input: AdminRequestsInput,
): Promise<ChatAdminRequestDTO[]> {
  const page = await listAdminRequestsPage(db, input);
  return page.items;
}
