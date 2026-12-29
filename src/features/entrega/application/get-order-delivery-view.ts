import "server-only";
import { ORDER_ACCESS_DENIED } from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import { buyerVariantVisibility } from "../../../lib/catalog/buyer-variant";
import { getPool } from "../../../lib/db/pool";
import { resolveEmailDeliveryToken } from "../../checkout/lib/order-access";
import type { Queryable } from "../data/db";
import { getSupportContact, type SupportContact } from "../data/settings";
import type { DeliveryField, ItemStatus, OrderStatus } from "../domain/types";
import {
  canRevealOrderContent,
  type SessionViewer,
} from "../domain/access-policy";
import { flattenForView } from "../domain/content-envelope";
import { ContentDecodeError, openContent } from "../infra/keyring";

export type OrderDeliveryRefundStatus = "requested" | "approved" | "done" | "rejected";

export type OrderDeliveryItemDTO = {
  productTitle: string;
  variantName: string;
  /** Admin Accounts/Codes: the UI omits the variant. */
  hideVariant?: boolean;
  quantity: number;
  fulfillmentStatus: ItemStatus;
  deliveredAt: string | null;
  /** Último estado del reembolso del ítem; opcional para consumidores previos. */
  refundStatus?: OrderDeliveryRefundStatus | null;
  /** Filas aplanadas SOLO si el ítem está `delivered` y el acceso fue autorizado. */
  content: DeliveryField[] | null;
};

export type OrderDeliveryViewDTO = {
  publicCode: string;
  status: OrderStatus;
  items: OrderDeliveryItemDTO[];
  support: SupportContact;
};

/**
 * Entrada del lector (AC-E18):
 * - `token`: el lector verifica el hash del token del pedido (fuente de autorización).
 * - `orderId`: el caller YA autorizó (sesión dueña o resolución del token de Storefront);
 *   si además pasa `viewer`, se revalida contra la política pura.
 */
export type OrderDeliveryViewInput =
  | { token: string }
  | { orderId: string; viewer?: SessionViewer };

type ViewRow = {
  public_code: string;
  status: OrderStatus;
  user_id: string | null;
  access_token_hash: Buffer | null;
  item_id: string | null;
  product_title: string | null;
  variant_name: string | null;
  quantity: number | null;
  fulfillment_status: ItemStatus | null;
  delivered_at: Date | null;
  content_enc: Buffer | null;
  manual_fulfillment_type: string | null;
  fulfillment_type: string | null;
  refund_status: string | null;
};

function toRefundStatus(raw: string | null): OrderDeliveryRefundStatus | null {
  switch (raw) {
    case "requested":
    case "approved":
    case "done":
    case "rejected":
      return raw;
    default:
      return null;
  }
}

const SELECT_VIEW = `SELECT o.public_code, o.status, o.user_id, o.access_token_hash,
       oi.id AS item_id, oi.product_title, oi.variant_name, oi.quantity,
       oi.fulfillment_status, d.delivered_at, d.content_enc, rf.status AS refund_status,
       p.manual_fulfillment_type, oi.fulfillment_type
FROM orders o
LEFT JOIN order_items oi ON oi.order_id = o.id
LEFT JOIN product_variants v ON v.id = oi.variant_id
LEFT JOIN products p ON p.id = v.product_id
LEFT JOIN deliveries d ON d.order_item_id = oi.id AND d.status = 'delivered'
LEFT JOIN LATERAL (
  SELECT r.status
    FROM refunds r
   WHERE r.order_item_id = oi.id
   ORDER BY r.created_at DESC, r.id DESC
   LIMIT 1
) rf ON true
WHERE `;

function decodeContent(blob: Buffer | null, revealed: boolean, productType: string | null): DeliveryField[] | null {
  if (!blob || !revealed) return null;
  try {
    return flattenForView(openContent(blob).value, productType);
  } catch (error) {
    if (error instanceof ContentDecodeError) return null;
    throw error;
  }
}

type LoadedRows = {
  rows: ViewRow[];
  /** El token fue un enlace de correo verificado (`order_access_tokens`). */
  emailToken: boolean;
};

async function loadRows(
  db: Queryable,
  input: OrderDeliveryViewInput,
): Promise<LoadedRows> {
  if ("token" in input) {
    const { hashOpaqueToken } = await import("../../../lib/tokens/opaque-token");
    const result = await db.query<ViewRow>(
      `${SELECT_VIEW}o.access_token_hash = $1 ORDER BY oi.created_at ASC, oi.id ASC`,
      [hashOpaqueToken(input.token)],
    );
    if (result.rows.length > 0) return { rows: result.rows, emailToken: false };
    // Token del enlace de correo (invitado): mismo hash, mismo 404 uniforme.
    const emailToken = await resolveEmailDeliveryToken(db, input.token);
    if (!emailToken) return { rows: [], emailToken: false };
    const byEmailToken = await db.query<ViewRow>(
      `${SELECT_VIEW}o.id = $1 ORDER BY oi.created_at ASC, oi.id ASC`,
      [emailToken.orderId],
    );
    return { rows: byEmailToken.rows, emailToken: true };
  }
  const result = await db.query<ViewRow>(
    `${SELECT_VIEW}o.id = $1 ORDER BY oi.created_at ASC, oi.id ASC`,
    [input.orderId],
  );
  return { rows: result.rows, emailToken: false };
}

/**
 * Único lector de `orders` + `order_items` + `deliveries` + `refunds` para la
 * vista cliente (AC-E18). Nunca devuelve `failure_reason`, `refunds.reason`,
 * `refunds.external_ref`, `content_enc`, `payload_enc` ni IDs internos.
 */
export async function getOrderDeliveryView(
  input: OrderDeliveryViewInput,
  db: Queryable = getPool(),
): Promise<OrderDeliveryViewDTO> {
  const loaded = await loadRows(db, input);
  const rows = loaded.rows;
  const head = rows[0];
  if (!head || !head.public_code) throw new BusinessError(ORDER_ACCESS_DENIED);

  const resource = {
    userId: head.user_id,
    accessTokenHash: head.access_token_hash,
  };

  let revealed: boolean;
  if ("token" in input) {
    // El token del checkout se verifica por igualdad de hash; el de correo ya
    // lo verificó `resolveEmailDeliveryToken` (purpose + TTL + timing-safe).
    revealed = loaded.emailToken || resource.accessTokenHash !== null;
  } else if (input.viewer) {
    revealed = canRevealOrderContent(resource, input.viewer);
  } else {
    // Puerto interno: Storefront resolvió el token o la sesión dueña antes de delegar.
    revealed = true;
  }
  if (!revealed) throw new BusinessError(ORDER_ACCESS_DENIED);

  const items: OrderDeliveryItemDTO[] = rows
    .filter((row) => row.item_id !== null)
    .map((row) => ({
      productTitle: row.product_title ?? "",
      variantName: row.variant_name ?? "",
      ...buyerVariantVisibility(row.manual_fulfillment_type, row.fulfillment_type),
      quantity: row.quantity ?? 0,
      fulfillmentStatus: row.fulfillment_status ?? "pending",
      deliveredAt: row.delivered_at ? row.delivered_at.toISOString() : null,
      refundStatus: toRefundStatus(row.refund_status),
      content: decodeContent(row.content_enc, revealed, row.manual_fulfillment_type),
    }));

  return {
    publicCode: head.public_code,
    status: head.status,
    items,
    support: await getSupportContact(db),
  };
}
