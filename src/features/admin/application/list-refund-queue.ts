import { z } from "zod";
import {
  AdminValidationError,
  runAdminRead,
  type ActionResult,
  type AdminDeps,
} from "../data/admin-mutation";
import {
  countRefundQueue,
  readRefundQueue,
  type RefundQueueCursor,
  type RefundQueueStatus,
} from "../data/refund-requests";
import { maskEmail } from "../../../lib/pii/mask-email";

/**
 * Allowlist AC-ORD-7/16: sin contenido entregado, `payload_enc`/`content_enc`,
 * tokens ni motivo interno. `guestWhatsapp` solo llega acá (cola de reembolsos).
 */
export type RefundQueueRowDTO = {
  refundId: string;
  orderId: string;
  orderCode: string;
  clientLabel: string;
  clientEmail: string | null;
  guestWhatsapp: string | null;
  /** Prorrateo de la línea fijado por Pagos; nunca se recalcula en Admin. */
  amountBob: string;
  /** Wallet credit in USD; `null` for rows closed before the USD conversion. */
  amountUsd: string | null;
  /** Provisional hasta la aprobación: el destino final lo elige el admin. */
  destination: "wallet" | "original_method";
  requestedAt: string;
  itemTitle: string | null;
  itemStatus: string | null;
  itemDelivered: boolean;
  clientRegistered: boolean;
};

export type RefundQueueDTO = {
  items: RefundQueueRowDTO[];
  nextCursor: string | null;
  total: number;
};

const inputSchema = z.strictObject({
  status: z.enum(["requested", "approved"]).default("requested"),
  destination: z.enum(["wallet", "original_method"]).optional(),
  search: z.string().trim().min(1).max(120).optional(),
  cursor: z.string().max(160).optional(),
  limit: z.number().int().min(1).max(50).default(20),
});

/** `connection()` saca la lectura del prerender (= `no-store`), inyectable en tests. */
async function defaultEnterRequestScope(): Promise<void> {
  const { connection } = await import("next/server");
  await connection();
}

function encodeCursor(cursor: RefundQueueCursor): string {
  return `${cursor.createdAt}|${cursor.id}`;
}

function decodeCursor(raw: string): RefundQueueCursor {
  const [createdAt, id] = raw.split("|");
  if (!createdAt || !id || Number.isNaN(Date.parse(createdAt)) || !z.uuid().safeParse(id).success) {
    throw new AdminValidationError({ cursor: ["invalid"] });
  }
  return { createdAt, id };
}

export type ListRefundQueueInput = z.input<typeof inputSchema>;

export async function listRefundQueue(
  deps: AdminDeps & { enterRequestScope?: () => Promise<void> },
  input: unknown = {},
): Promise<ActionResult<RefundQueueDTO>> {
  await (deps.enterRequestScope ?? defaultEnterRequestScope)();
  return runAdminRead(deps, "refunds.queue.list", async (db) => {
    const parsed = inputSchema.safeParse(input);
    if (!parsed.success) {
      const fields: Record<string, string[]> = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path.length > 0 ? issue.path.join(".") : "_";
        (fields[key] ??= []).push(issue.code);
      }
      throw new AdminValidationError(fields);
    }
    const filters = {
      status: parsed.data.status as RefundQueueStatus,
      destination: parsed.data.destination ?? null,
      search: parsed.data.search ?? null,
    };
    const cursor = parsed.data.cursor ? decodeCursor(parsed.data.cursor) : undefined;
    const page = await readRefundQueue(db, { filters, cursor, limit: parsed.data.limit });
    const items: RefundQueueRowDTO[] = page.items.map((row) => ({
      refundId: row.refundId,
      orderId: row.orderId,
      orderCode: row.orderCode,
      clientLabel: row.clientLabel,
      clientEmail:
        row.clientEmail === null
          ? null
          : row.clientAnonymized
            ? maskEmail(row.clientEmail)
            : row.clientEmail,
      guestWhatsapp: row.guestWhatsapp,
      amountBob: row.amountBob,
      amountUsd: row.amountUsd,
      destination: row.destination === "wallet" ? "wallet" : "original_method",
      requestedAt: row.requestedAt,
      itemTitle: row.itemTitle,
      itemStatus: row.itemStatus,
      itemDelivered: row.itemDelivered,
      clientRegistered: row.clientRegistered,
    }));
    return {
      items,
      nextCursor: page.nextCursor ? encodeCursor(page.nextCursor) : null,
      total: await countRefundQueue(db, filters),
    };
  });
}
