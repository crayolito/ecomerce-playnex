import { z } from "zod";
import {
  AdminValidationError,
  runAdminRead,
  type ActionResult,
  type AdminDeps,
} from "../data/admin-mutation";
import { countOrders, readOrders, type OrderCursor, type OrderDeliveryFilter, type OrderListFilters } from "../data/orders";
import { listAdminDeliveryItemsByOrderIds, type AdminOrderDeliveryItem } from "../../entrega/data/admin-queue";
import { maskEmail } from "../../../lib/pii/mask-email";

/** `orders.status` (CHECK del schema). El enum vive acá y en la UI, no en la query. */
export const ORDER_STATUSES = [
  "pending_payment",
  "paid",
  "fulfilling",
  "completed",
  "expired",
  "cancelled",
] as const;

export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const ORDER_ORIGINS = ["storefront", "admin"] as const;
export type OrderOrigin = (typeof ORDER_ORIGINS)[number];

export const ORDER_BUYER_TYPES = ["guest", "customer", "reseller"] as const;
export type OrderBuyerType = (typeof ORDER_BUYER_TYPES)[number];

export const ORDER_DELIVERY_FILTERS = ["manual_pending", "failed"] as const satisfies readonly OrderDeliveryFilter[];
export type { OrderDeliveryFilter };

/** Allowlist design §8: sin email crudo, sin contenido, sin `access_token_hash`. */
export type OrderRowDTO = {
  id: string;
  publicCode: string;
  status: OrderStatus;
  currency: string;
  total: string;
  needsAttention: boolean;
  createdAt: string;
  clientLabel: string;
  origin: OrderOrigin;
  buyerType: OrderBuyerType;
  /** Ítems awaiting_manual/failed de pedidos vivos, allowlisted sin motivo interno. */
  deliveryItems: AdminOrderDeliveryItem[];
};

export type OrderListDTO = {
  items: OrderRowDTO[];
  nextCursor: string | null;
  total: number;
};

const inputSchema = z.strictObject({
  status: z.enum(ORDER_STATUSES).optional(),
  needsAttention: z.boolean().optional(),
  currency: z.enum(["BOB", "USD"]).optional(),
  email: z.email().max(254).optional(),
  buyerType: z.enum(ORDER_BUYER_TYPES).optional(),
  origin: z.enum(ORDER_ORIGINS).optional(),
  provider: z.string().min(1).max(64).optional(),
  /** UUID de producto o variante para el EXISTS de ítems. */
  productId: z.uuid().optional(),
  delivery: z.enum(ORDER_DELIVERY_FILTERS).optional(),
  cursor: z.string().max(120).optional(),
  limit: z.number().int().min(1).max(50).default(20),
});

type ListInput = {
  status?: OrderStatus;
  needsAttention?: boolean;
  currency?: "BOB" | "USD";
  email?: string;
  buyerType?: OrderBuyerType;
  origin?: OrderOrigin;
  provider?: string;
  productId?: string;
  delivery?: OrderDeliveryFilter;
  cursor?: string;
  limit?: number;
};

/** `connection()` saca la lectura del prerender (= `no-store`); inyectable para `node:test`. */
async function defaultEnterRequestScope(): Promise<void> {
  const { connection } = await import("next/server");
  await connection();
}

function encodeCursor(cursor: OrderCursor): string {
  return `${cursor.createdAt}|${cursor.id}`;
}

function decodeCursor(raw: string): OrderCursor {
  const [createdAt, id] = raw.split("|");
  if (!createdAt || !id || Number.isNaN(Date.parse(createdAt)) || !z.uuid().safeParse(id).success) {
    throw new AdminValidationError({ cursor: ["invalid"] });
  }
  return { createdAt, id };
}

function toFilters(input: z.output<typeof inputSchema>): OrderListFilters {
  return {
    status: input.status ?? null,
    needsAttention: input.needsAttention ?? null,
    currency: input.currency ?? null,
    email: input.email ?? null,
    buyerType: input.buyerType ?? null,
    origin: input.origin ?? null,
    provider: input.provider ?? null,
    productId: input.productId ?? null,
    delivery: input.delivery ?? null,
  };
}

export async function listOrders(
  deps: AdminDeps & { enterRequestScope?: () => Promise<void> },
  input: ListInput = {},
): Promise<ActionResult<OrderListDTO>> {
  await (deps.enterRequestScope ?? defaultEnterRequestScope)();
  return runAdminRead(deps, "orders.list", async (db) => {
    const parsed = inputSchema.safeParse(input);
    if (!parsed.success) {
      const fields: Record<string, string[]> = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path.length > 0 ? issue.path.join(".") : "_";
        (fields[key] ??= []).push(issue.code);
      }
      throw new AdminValidationError(fields);
    }
    const filters = toFilters(parsed.data);
    const cursor = parsed.data.cursor ? decodeCursor(parsed.data.cursor) : undefined;
    const page = await readOrders(db, { filters, cursor, limit: parsed.data.limit });
    const deliveryItemsByOrder = await listAdminDeliveryItemsByOrderIds(
      db,
      page.items.map((row) => row.id),
    );
    const items: OrderRowDTO[] = page.items.map((row) => ({
      id: row.id,
      publicCode: row.publicCode,
      status: row.status as OrderStatus,
      currency: row.currency,
      total: row.total,
      needsAttention: row.needsAttention,
      createdAt: row.createdAt,
      // Contacto de soporte; enmascarado si el usuario se anonimizó (AC-CLI-2).
      clientLabel: row.clientEmail
        ? row.clientAnonymized
          ? maskEmail(row.clientEmail)
          : row.clientEmail
        : "Sin contacto",
      origin: row.origin as OrderOrigin,
      buyerType: row.buyerType as OrderBuyerType,
      deliveryItems: deliveryItemsByOrder.get(row.id) ?? [],
    }));
    return {
      items,
      nextCursor: page.nextCursor ? encodeCursor(page.nextCursor) : null,
      total: await countOrders(db, filters),
    };
  });
}
