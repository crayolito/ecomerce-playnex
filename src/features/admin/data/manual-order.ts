import "server-only";
import type { PoolClient } from "pg";
import { VARIANT_UNAVAILABLE } from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import type { PriceRegion } from "../../../lib/currency/region-pricing";
import { insertAudit } from "../../../lib/audit/insert-audit";

export type ManualOrderLineInput = {
  variantId: string;
  quantity: number;
};

export type ManualOrderLineResolved = {
  variantId: string;
  productTitle: string;
  variantName: string;
  fulfillmentType: string;
  manualFulfillmentType: string | null;
  inputSchema: unknown;
  stockQuantity: number | null;
  costAmount: string | null;
  costCurrency: "BOB" | "USD" | null;
};

/**
 * Snapshot de las variantes del alta manual. Mismas reglas de visibilidad que el
 * checkout (`loadVariantSnap`): activas, no borradas, producto activo; las no
 * `own_stock` deben estar disponibles en la vista de catálogo.
 */
export async function loadManualOrderVariant(
  db: Pick<PoolClient, "query">,
  variantId: string,
): Promise<ManualOrderLineResolved> {
  const result = await db.query<ManualOrderLineResolved>(
    `SELECT p.title AS "productTitle",
            v.name AS "variantName",
            v.fulfillment_type AS "fulfillmentType",
            p.manual_fulfillment_type AS "manualFulfillmentType",
            p.input_schema AS "inputSchema",
            v.stock_quantity AS "stockQuantity",
            v.cost_amount::text AS "costAmount",
            v.cost_currency AS "costCurrency"
       FROM product_variants v
       JOIN products p ON p.id = v.product_id
      WHERE v.id = $1::uuid
        AND v.deleted_at IS NULL
        AND v.is_enabled
        AND p.deleted_at IS NULL
        AND p.status = 'active'`,
    [variantId],
  );
  const row = result.rows[0];
  if (!row) throw new BusinessError(VARIANT_UNAVAILABLE);
  // own_stock y manual_chat con tope se deciden por UPDATE atómico (INSUFFICIENT_STOCK).
  if (row.fulfillmentType !== "own_stock" && row.fulfillmentType !== "manual_chat") {
    const avail = await db.query<{ ok: boolean }>(
      `SELECT COALESCE(is_available, false) AS ok
         FROM v_variant_availability
        WHERE variant_id = $1::uuid`,
      [variantId],
    );
    if (!avail.rows[0]?.ok) throw new BusinessError(VARIANT_UNAVAILABLE);
  }
  return { ...row, variantId };
}

export type CreateManualOrderRowInput = {
  userId: string;
  guestEmail: string | null;
  /** `guest` exige guestEmail y user_id NULL; `customer`/`reseller` exigen user_id. */
  buyerType: "guest" | "customer" | "reseller";
  adminId: string;
  currency: "BOB" | "USD";
  subtotal: string;
  total: string;
  priceAudience: "client" | "reseller";
  priceRegion: PriceRegion;
  fxRateToBob: string;
  status: "pending_payment" | "paid";
  paidAt: string | null;
  expiresAt: string | null;
  lines: {
    variantId: string;
    productTitle: string;
    variantName: string;
    fulfillmentType: string;
    quantity: number;
    listPrice: string;
    resellerDiscountPct: string;
    unitPrice: string;
    lineTotal: string;
    costAmount: string | null;
    costCurrency: "BOB" | "USD" | null;
    costFxRate: string | null;
    costBob: string | null;
    inputData: Record<string, unknown>;
    fulfillmentStatus: "reserved" | "pending";
  }[];
  auditIp: string | null;
  auditCorrelationId: string | null;
  /** Corre después de insertar ítems/stock y antes de COMMIT. */
  onCreated?: (orderId: string, orderItemIds: string[]) => Promise<void>;
};

export type CreateManualOrderRowResult = {
  id: string;
  publicCode: string;
  orderItemIds: string[];
};

/**
 * Inserta pedido + ítems + auditoría en la TX del caller. NO reserva stock ni
 * encola jobs: esos efectos los orquesta la aplicación (misma TX) después de
 * obtener `orderItemIds`.
 */
export async function insertManualOrder(
  db: Pick<PoolClient, "query">,
  input: CreateManualOrderRowInput,
): Promise<CreateManualOrderRowResult> {
  const order = await db.query<{ id: string; public_code: string }>(
    `INSERT INTO orders (
       user_id, guest_email, buyer_type, access_token_hash, status,
       currency, subtotal, discount_total, total, expires_at, created_ip,
       price_audience, fx_rate_to_bob, origin, created_by_admin_id, paid_at, price_region
     ) VALUES (
       $1, $2, $3, NULL, $4,
       $5, $6::numeric, 0, $6::numeric, $11::timestamptz, NULL,
       $7, $8::numeric, 'admin', $9::uuid, $10::timestamptz, $12
     )
     RETURNING id::text AS id, public_code`,
    [
      input.buyerType === "guest" ? null : input.userId,
      input.buyerType === "guest" ? input.guestEmail : null,
      input.buyerType,
      input.status,
      input.currency,
      input.total,
      input.priceAudience,
      input.fxRateToBob,
      input.adminId,
      input.paidAt,
      input.expiresAt,
      input.priceRegion,
    ],
  );
  const created = order.rows[0];

  const orderItemIds: string[] = [];
  for (const line of input.lines) {
    const item = await db.query<{ id: string }>(
      `INSERT INTO order_items (
         order_id, variant_id, product_title, variant_name, fulfillment_type,
         quantity, list_price, promo_discount_pct, reseller_discount_pct,
         unit_price, line_total, cost_amount, cost_currency, cost_fx_rate, cost_bob,
         input_data, fulfillment_status
       ) VALUES (
         $1::uuid, $2::uuid, $3, $4, $5,
         $6, $7::numeric, 0, $8::numeric,
         $9::numeric, $10::numeric, $11::numeric, $12, $13::numeric, $14::numeric,
         $15::jsonb, $16
       ) RETURNING id::text AS id`,
      [
        created.id,
        line.variantId,
        line.productTitle,
        line.variantName,
        line.fulfillmentType,
        line.quantity,
        line.listPrice,
        line.resellerDiscountPct,
        line.unitPrice,
        line.lineTotal,
        line.costAmount,
        line.costCurrency,
        line.costFxRate,
        line.costBob,
        JSON.stringify(line.inputData),
        line.fulfillmentStatus,
      ],
    );
    orderItemIds.push(item.rows[0].id);
  }

  await insertAudit(db, {
    actorType: "user",
    actorUserId: input.adminId,
    action: "orders.manual_create",
    entityType: "order",
    entityId: created.id,
    after: {
      public_code: created.public_code,
      origin: "admin",
      buyer_type: input.buyerType,
      price_region: input.priceRegion,
      status: input.status,
      currency: input.currency,
      total: input.total,
      items: input.lines.map((line) => ({
        variant_id: line.variantId,
        quantity: line.quantity,
        unit_price: line.unitPrice,
        line_total: line.lineTotal,
      })),
    },
    ip: input.auditIp,
    correlationId: input.auditCorrelationId,
  });

  if (input.onCreated) await input.onCreated(created.id, orderItemIds);

  return { id: created.id, publicCode: created.public_code, orderItemIds };
}
