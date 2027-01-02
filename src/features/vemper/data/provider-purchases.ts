import type { Queryable } from "../../entrega";

/**
 * Historial de productos comprados a un proveedor (`/admin/proveedores/[provider]`).
 *
 * Cada `order_item` puede tener varios intentos en `provider_orders` (fallo y
 * reintento); para no duplicar cantidad/ingreso se toma el intent más reciente
 * por ítem del proveedor. Todos los importes se calculan en SQL como `numeric`
 * y viajan como string decimal. Si falta el costo del proveedor se devuelve
 * `null` (la UI muestra «—»); nunca se inventa un costo ni una ganancia.
 */
export const PROVIDER_PURCHASES_PAGE_SIZE = 25;
export const PROVIDER_PURCHASES_PRODUCTS_LIMIT = 50;

export type ProviderPurchaseTotals = {
  products: number;
  quantity: number;
  revenueBob: string;
  costBob: string | null;
  profitBob: string | null;
  orders: number;
  itemsTotal: number;
  failed: number;
};

export type ProviderPurchaseProductRow = {
  variantId: string;
  productTitle: string;
  variantName: string;
  quantity: number;
  revenueBob: string;
  costBob: string | null;
  profitBob: string | null;
  orders: number;
  failed: number;
};

export type ProviderPurchaseOrderRow = {
  providerOrderId: string;
  orderId: string;
  orderPublicCode: string;
  orderStatus: string;
  providerStatus: string;
  providerCreatedAt: string;
  productTitle: string;
  variantName: string;
  quantity: number;
  revenueBob: string;
  costBob: string | null;
  profitBob: string | null;
  fulfillmentStatus: string;
  lastError: string | null;
};

export type ProviderPurchasesPage = {
  totals: ProviderPurchaseTotals;
  products: ProviderPurchaseProductRow[];
  orders: ProviderPurchaseOrderRow[];
  itemsTotal: number;
  page: number;
  pageSize: number;
};

const LATEST_INTENT_SCOPED = `
  WITH latest_intent AS (
    SELECT DISTINCT ON (po.order_item_id)
           po.id AS provider_order_id,
           po.order_item_id,
           po.status AS provider_status,
           po.cost_total_usd,
           po.last_error,
           po.created_at AS provider_created_at
      FROM provider_orders po
     WHERE po.provider = $1
     ORDER BY po.order_item_id, po.created_at DESC, po.id DESC
  ),
  scoped AS (
    SELECT li.provider_order_id,
           li.order_item_id,
           li.provider_status,
           li.last_error,
           li.provider_created_at,
           oi.variant_id,
           oi.product_title,
           oi.variant_name,
           oi.quantity,
           oi.fulfillment_status,
           o.id AS order_id,
           o.public_code AS order_public_code,
           o.status AS order_status,
           CASE
             WHEN o.currency = 'BOB' THEN oi.line_total
             ELSE round(oi.line_total * o.fx_rate_to_bob, 2)
           END AS revenue_bob,
           CASE
             WHEN li.cost_total_usd IS NOT NULL
               THEN round(li.cost_total_usd * o.fx_rate_to_bob, 2)
             WHEN oi.cost_bob IS NOT NULL
               THEN round(oi.cost_bob * oi.quantity, 2)
             ELSE NULL
           END AS cost_bob
      FROM latest_intent li
      JOIN order_items oi ON oi.id = li.order_item_id
      JOIN orders o ON o.id = oi.order_id
     WHERE o.status IN ('paid', 'fulfilling', 'completed')
  )`;

const FAILED_EXPR =
  "(provider_status IN ('failed', 'requires_action') OR fulfillment_status = 'failed')";

export async function loadProviderPurchases(
  db: Queryable,
  provider: string,
  input: { page?: number; pageSize?: number } = {},
): Promise<ProviderPurchasesPage> {
  const pageSize = Math.min(100, Math.max(1, input.pageSize ?? PROVIDER_PURCHASES_PAGE_SIZE));

  const totalsResult = await db.query<{
    products: number;
    quantity: number;
    revenue_bob: string;
    cost_bob: string | null;
    profit_bob: string | null;
    orders: number;
    items_total: number;
    failed: number;
  }>(
    `${LATEST_INTENT_SCOPED}
     SELECT count(DISTINCT variant_id)::int AS products,
            COALESCE(sum(quantity), 0)::int AS quantity,
            COALESCE(round(sum(revenue_bob), 2), 0)::numeric(14,2)::text AS revenue_bob,
            CASE
              WHEN count(*) > 0 AND bool_and(cost_bob IS NOT NULL)
                THEN round(sum(cost_bob), 2)::numeric(14,2)::text
              ELSE NULL
            END AS cost_bob,
            CASE
              WHEN count(*) > 0 AND bool_and(cost_bob IS NOT NULL)
                THEN round(sum(revenue_bob - cost_bob), 2)::numeric(14,2)::text
              ELSE NULL
            END AS profit_bob,
            count(DISTINCT order_id)::int AS orders,
            count(*)::int AS items_total,
            count(*) FILTER (WHERE ${FAILED_EXPR})::int AS failed
       FROM scoped`,
    [provider],
  );
  const totalsRow = totalsResult.rows[0];
  const itemsTotal = totalsRow?.items_total ?? 0;
  const totalPages = Math.max(1, Math.ceil(itemsTotal / pageSize));
  const page = Math.min(Math.max(1, input.page ?? 1), totalPages);

  const productsResult = await db.query<ProviderPurchaseProductRow>(
    `${LATEST_INTENT_SCOPED}
     SELECT variant_id::text AS "variantId",
            product_title AS "productTitle",
            variant_name AS "variantName",
            sum(quantity)::int AS quantity,
            round(sum(revenue_bob), 2)::numeric(14,2)::text AS "revenueBob",
            CASE
              WHEN bool_and(cost_bob IS NOT NULL)
                THEN round(sum(cost_bob), 2)::numeric(14,2)::text
              ELSE NULL
            END AS "costBob",
            CASE
              WHEN bool_and(cost_bob IS NOT NULL)
                THEN round(sum(revenue_bob - cost_bob), 2)::numeric(14,2)::text
              ELSE NULL
            END AS "profitBob",
            count(DISTINCT order_id)::int AS orders,
            count(*) FILTER (WHERE ${FAILED_EXPR})::int AS failed
       FROM scoped
      GROUP BY variant_id, product_title, variant_name
      ORDER BY sum(revenue_bob) DESC,
               product_title ASC,
               variant_name ASC
      LIMIT $2`,
    [provider, PROVIDER_PURCHASES_PRODUCTS_LIMIT],
  );

  const ordersResult = await db.query<ProviderPurchaseOrderRow>(
    `${LATEST_INTENT_SCOPED}
     SELECT provider_order_id::text AS "providerOrderId",
            order_id::text AS "orderId",
            order_public_code AS "orderPublicCode",
            order_status AS "orderStatus",
            provider_status AS "providerStatus",
            provider_created_at::text AS "providerCreatedAt",
            product_title AS "productTitle",
            variant_name AS "variantName",
            quantity,
            round(revenue_bob, 2)::numeric(14,2)::text AS "revenueBob",
            CASE
              WHEN cost_bob IS NULL THEN NULL
              ELSE cost_bob::numeric(14,2)::text
            END AS "costBob",
            CASE
              WHEN cost_bob IS NULL THEN NULL
              ELSE round(revenue_bob - cost_bob, 2)::numeric(14,2)::text
            END AS "profitBob",
            fulfillment_status AS "fulfillmentStatus",
            last_error AS "lastError"
       FROM scoped
      ORDER BY provider_created_at DESC, provider_order_id DESC
      LIMIT $2 OFFSET $3`,
    [provider, pageSize, (page - 1) * pageSize],
  );

  return {
    totals: {
      products: totalsRow?.products ?? 0,
      quantity: totalsRow?.quantity ?? 0,
      revenueBob: totalsRow?.revenue_bob ?? "0.00",
      costBob: totalsRow?.cost_bob ?? null,
      profitBob: totalsRow?.profit_bob ?? null,
      orders: totalsRow?.orders ?? 0,
      itemsTotal,
      failed: totalsRow?.failed ?? 0,
    },
    products: productsResult.rows,
    orders: ordersResult.rows,
    itemsTotal,
    page,
    pageSize,
  };
}
