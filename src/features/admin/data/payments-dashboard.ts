import "server-only";
import type { Pool } from "pg";
import { windowSql, type MetricsWindow } from "./metrics";

/**
 * Lecturas del apartado Pagos (`/admin/pagos`). Todo se agrega en SQL como
 * `numeric` y viaja como string decimal: nunca float, nunca suma de monedas
 * incomparables y nunca costo/ganancia inventados cuando falta el costo.
 */

type DB = Pick<Pool, "query">;

export type PaymentsByMethodRow = {
  methodCode: string;
  paymentCount: number;
  totalBob: string;
};

export type PaidProductRow = {
  variantId: string;
  productTitle: string;
  variantName: string;
  /** `null` = pedido pagado sin pago confirmado asociado (p. ej. alta manual). */
  methodCode: string | null;
  quantity: number;
  revenueBob: string;
  costBob: string | null;
  profitBob: string | null;
};

export const PAID_PRODUCTS_PAGE_SIZE = 25;

const PAID_ORDER_STATUSES = "('paid', 'fulfilling', 'completed')";

/** Ingresos confirmados por método, incluyendo métodos con 0 pagos en la ventana. */
export async function readPaymentsByMethod(
  db: DB,
  window: MetricsWindow,
): Promise<PaymentsByMethodRow[]> {
  const w = windowSql("p.confirmed_at", window, 1);
  const r = await db.query<PaymentsByMethodRow>(
    `SELECT pm.code AS "methodCode",
            count(p.id)::int AS "paymentCount",
            COALESCE(sum(p.amount_bob), 0)::numeric(14,2)::text AS "totalBob"
       FROM payment_methods pm
       LEFT JOIN payments p
         ON p.method_code = pm.code
        AND p.status = 'confirmed'
        AND ${w.sql}
      GROUP BY pm.code, pm.position
      ORDER BY pm.position ASC, pm.code ASC`,
    w.params,
  );
  return r.rows;
}

/** Total de grupos producto+variante+método con pedidos pagados en la ventana. */
export async function countPaidProducts(
  db: DB,
  window: MetricsWindow,
): Promise<number> {
  const w = windowSql("COALESCE(p.confirmed_at, o.paid_at, o.created_at)", window, 1);
  const r = await db.query<{ total: number }>(
    `SELECT count(*)::int AS total
       FROM (
         SELECT 1
           FROM order_items oi
           JOIN orders o ON o.id = oi.order_id
           LEFT JOIN payments p ON p.order_id = o.id AND p.status = 'confirmed'
          WHERE o.status IN ${PAID_ORDER_STATUSES}
            AND ${w.sql}
          GROUP BY oi.variant_id, oi.product_title, oi.variant_name, p.method_code
       ) grouped`,
    w.params,
  );
  return r.rows[0]?.total ?? 0;
}

/**
 * Productos pagados agrupados por variante y método, paginados en SQL.
 * Ingreso siempre en Bs: pedidos BOB usan `line_total`; USD usa el FX congelado
 * del pedido (`fx_rate_to_bob`). Costo/ganancia quedan `null` si algún ítem del
 * grupo no tiene `cost_bob` (nunca se asume 0).
 */
export async function readPaidProducts(
  db: DB,
  window: MetricsWindow,
  page: { limit: number; offset: number },
): Promise<PaidProductRow[]> {
  const w = windowSql("COALESCE(p.confirmed_at, o.paid_at, o.created_at)", window, 1);
  const r = await db.query<PaidProductRow>(
    `WITH scoped AS (
       SELECT oi.variant_id,
              oi.product_title,
              oi.variant_name,
              p.method_code,
              oi.quantity,
              CASE
                WHEN o.currency = 'BOB' THEN oi.line_total
                ELSE round(oi.line_total * o.fx_rate_to_bob, 2)
              END AS revenue_bob,
              CASE
                WHEN oi.cost_bob IS NULL THEN NULL
                ELSE round(oi.cost_bob * oi.quantity, 2)
              END AS cost_bob_total
         FROM order_items oi
         JOIN orders o ON o.id = oi.order_id
         LEFT JOIN payments p ON p.order_id = o.id AND p.status = 'confirmed'
        WHERE o.status IN ${PAID_ORDER_STATUSES}
          AND ${w.sql}
     ), grouped AS (
       SELECT variant_id,
              product_title,
              variant_name,
              method_code,
              sum(quantity)::int AS quantity,
              sum(revenue_bob) AS revenue_bob,
              CASE
                WHEN bool_and(cost_bob_total IS NOT NULL) THEN round(sum(cost_bob_total), 2)
                ELSE NULL
              END AS cost_bob
         FROM scoped
        GROUP BY variant_id, product_title, variant_name, method_code
     )
     SELECT variant_id::text AS "variantId",
            product_title AS "productTitle",
            variant_name AS "variantName",
            method_code AS "methodCode",
            quantity,
            round(revenue_bob, 2)::text AS "revenueBob",
            cost_bob::text AS "costBob",
            CASE
              WHEN cost_bob IS NULL THEN NULL
              ELSE round(revenue_bob - cost_bob, 2)::text
            END AS "profitBob"
       FROM grouped
      ORDER BY quantity DESC,
               revenue_bob DESC,
               product_title ASC,
               variant_name ASC,
               COALESCE(method_code, '') ASC
      LIMIT $${w.nextIndex} OFFSET $${w.nextIndex + 1}`,
    [...w.params, page.limit, page.offset],
  );
  return r.rows;
}
