import type { Queryable } from "../../entrega";

/**
 * Detalle bajo demanda de un ítem del espejo (`provider_variants`) y su
 * relación con pedidos reales (S3). Se lee sólo para el ítem seleccionado:
 * tres queries acotadas (ítem + vínculos + pedidos), sin N+1 sobre la tabla.
 */

export type ProviderVariantOrderStatus =
  | "pending_payment"
  | "paid"
  | "fulfilling"
  | "completed"
  | "expired"
  | "cancelled";

export type ProviderVariantCategory = {
  externalId: string;
  name: string;
};

export type ProviderVariantDetailItem = {
  id: string;
  provider: string;
  externalPriceId: string;
  externalProductId: string | null;
  externalTitle: string | null;
  externalName: string | null;
  cost: string;
  costSourceAmount: string | null;
  costSourceCurrency: string | null;
  stock: number | null;
  isActive: boolean;
  missingSince: string | null;
  categoryExternalIds: string[];
  categories: ProviderVariantCategory[];
  validationStatus: "valid" | "invalid" | "pending";
  validationReasons: Array<{ code: string; field: string }>;
  validatedAt: string | null;
};

export type ProviderVariantLinkedProduct = {
  productId: string;
  productTitle: string;
  variantId: string;
  variantName: string;
  fulfillmentType: string;
  isEnabled: boolean;
};

export type ProviderVariantOrder = {
  orderId: string;
  publicCode: string;
  status: ProviderVariantOrderStatus;
  createdAt: string;
  quantity: number;
  productTitle: string;
  variantName: string;
};

export type ProviderVariantDetail = {
  item: ProviderVariantDetailItem;
  linkedProducts: ProviderVariantLinkedProduct[];
  orders: ProviderVariantOrder[];
  ordersLimit: number;
  hasMoreOrders: boolean;
};

export const PROVIDER_VARIANT_ORDER_LIMIT = 20;
const MAX_ORDER_LIMIT = 50;
const MAX_LINKED_PRODUCTS = 100;

type DetailRow = {
  id: string;
  provider: string;
  external_price_id: string;
  external_product_id: string | null;
  external_title: string | null;
  external_name: string | null;
  cost: string;
  cost_source_amount: string | null;
  cost_source_currency: string | null;
  stock: number | null;
  is_active: boolean;
  missing_since: string | null;
  category_external_ids: string[];
  categories: ProviderVariantCategory[];
  validation_status: ProviderVariantDetailItem["validationStatus"];
  validation_reasons: Array<{ code: string; field: string }>;
  validated_at: string | null;
};

type LinkedRow = {
  product_id: string;
  product_title: string;
  variant_id: string;
  variant_name: string;
  fulfillment_type: string;
  is_enabled: boolean;
};

type OrderRow = {
  order_id: string;
  public_code: string;
  status: ProviderVariantOrderStatus;
  created_at: string;
  quantity: number;
  product_title: string;
  variant_name: string;
};

type QueryableLike = Pick<Queryable, "query">;

async function loadDetailItem(
  db: QueryableLike,
  provider: string,
  providerVariantId: string,
): Promise<ProviderVariantDetailItem | null> {
  const result = await db.query<DetailRow>(
    `SELECT pv.id, pv.provider, pv.external_price_id, pv.external_product_id,
            pv.external_title, pv.external_name, pv.cost::text AS cost,
            pv.cost_source_amount::text AS cost_source_amount, pv.cost_source_currency,
            pv.stock, pv.is_active, pv.missing_since::text AS missing_since,
            pv.category_external_ids,
            COALESCE((
              SELECT json_agg(json_build_object('externalId', pc.external_id, 'name', pc.name) ORDER BY pc.name)
                FROM provider_categories pc
               WHERE pc.provider = pv.provider
                 AND pc.external_id = ANY(pv.category_external_ids)
            ), '[]'::json) AS categories,
            pv.validation_status, pv.validation_reasons,
            pv.validated_at::text AS validated_at
       FROM provider_variants pv
      WHERE pv.provider = $1 AND pv.id = $2`,
    [provider, providerVariantId],
  );
  const row = result.rows[0];
  if (!row) return null;
  return {
    id: row.id,
    provider: row.provider,
    externalPriceId: row.external_price_id,
    externalProductId: row.external_product_id,
    externalTitle: row.external_title,
    externalName: row.external_name,
    cost: row.cost,
    costSourceAmount: row.cost_source_amount,
    costSourceCurrency: row.cost_source_currency,
    stock: row.stock,
    isActive: row.is_active,
    missingSince: row.missing_since,
    categoryExternalIds: row.category_external_ids,
    categories: row.categories,
    validationStatus: row.validation_status,
    validationReasons: row.validation_reasons,
    validatedAt: row.validated_at,
  };
}

export async function loadProviderVariantLinkedProducts(
  db: QueryableLike,
  provider: string,
  providerVariantId: string,
): Promise<ProviderVariantLinkedProduct[]> {
  const result = await db.query<LinkedRow>(
    `SELECT v.id AS variant_id, p.id AS product_id, p.title AS product_title,
            v.name AS variant_name, v.fulfillment_type, v.is_enabled
       FROM product_variants v
       JOIN provider_variants pv ON pv.id = v.provider_variant_id
       JOIN products p ON p.id = v.product_id
      WHERE pv.provider = $1 AND pv.id = $2
        AND v.deleted_at IS NULL AND p.deleted_at IS NULL
      ORDER BY p.title, v.name
      LIMIT $3`,
    [provider, providerVariantId, MAX_LINKED_PRODUCTS],
  );
  return result.rows.map((row) => ({
    productId: row.product_id,
    productTitle: row.product_title,
    variantId: row.variant_id,
    variantName: row.variant_name,
    fulfillmentType: row.fulfillment_type,
    isEnabled: row.is_enabled,
  }));
}

export async function loadProviderVariantOrders(
  db: QueryableLike,
  provider: string,
  providerVariantId: string,
  limit = PROVIDER_VARIANT_ORDER_LIMIT,
): Promise<{ orders: ProviderVariantOrder[]; hasMore: boolean }> {
  const bounded = Math.min(MAX_ORDER_LIMIT, Math.max(1, Math.trunc(limit)));
  const result = await db.query<OrderRow>(
    `SELECT o.id AS order_id, o.public_code, o.status,
            o.created_at::text AS created_at,
            SUM(oi.quantity)::int AS quantity,
            string_agg(DISTINCT oi.product_title, ' · ') AS product_title,
            string_agg(DISTINCT oi.variant_name, ' · ') AS variant_name
       FROM provider_variants pv
       JOIN product_variants v
         ON v.provider_variant_id = pv.id AND v.deleted_at IS NULL
       JOIN order_items oi ON oi.variant_id = v.id
       JOIN orders o ON o.id = oi.order_id
      WHERE pv.provider = $1 AND pv.id = $2
      GROUP BY o.id, o.public_code, o.status, o.created_at
      ORDER BY o.created_at DESC, o.id DESC
      LIMIT $3`,
    [provider, providerVariantId, bounded + 1],
  );
  const hasMore = result.rows.length > bounded;
  const rows = result.rows.slice(0, bounded);
  return {
    orders: rows.map((row) => ({
      orderId: row.order_id,
      publicCode: row.public_code,
      status: row.status,
      createdAt: row.created_at,
      quantity: Number(row.quantity),
      productTitle: row.product_title,
      variantName: row.variant_name,
    })),
    hasMore,
  };
}

/** `null` si el ítem no existe o pertenece a otro proveedor (alcance por objeto). */
export async function loadProviderVariantDetail(
  db: QueryableLike,
  provider: string,
  providerVariantId: string,
  orderLimit = PROVIDER_VARIANT_ORDER_LIMIT,
): Promise<ProviderVariantDetail | null> {
  const item = await loadDetailItem(db, provider, providerVariantId);
  if (!item) return null;
  const [linkedProducts, orderHistory] = await Promise.all([
    loadProviderVariantLinkedProducts(db, provider, providerVariantId),
    loadProviderVariantOrders(db, provider, providerVariantId, orderLimit),
  ]);
  return {
    item,
    linkedProducts,
    orders: orderHistory.orders,
    ordersLimit: Math.min(MAX_ORDER_LIMIT, Math.max(1, Math.trunc(orderLimit))),
    hasMoreOrders: orderHistory.hasMore,
  };
}
