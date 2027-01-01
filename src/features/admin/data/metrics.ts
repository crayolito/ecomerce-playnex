import "server-only";
import type { Pool } from "pg";

/**
 * Dashboard (AC-DASH-1..8). Todo en servidor y sin caché; el dinero sale de
 * `orders.total` congelado, separado por moneda y sumado en SQL como `numeric`
 * (`::text`), nunca float ni precio resuelto por rol. Una fuente que todavía no
 * existe (tickets) se detecta contra el catálogo y sale `unavailable`: no se
 * inventa un 0 ni un valor plausible.
 */

type DB = Pick<Pool, "query">;

export type MetricCount =
  | { status: "ok"; count: number }
  | { status: "unavailable" };

export type OrdersByStatus = { status: string; count: number };

export type TopProductRow = {
  variantId: string;
  productTitle: string;
  variantName: string;
  quantity: number;
  total: string;
  currency: string;
};

export type TopCustomerRow = {
  /** `null` cuando el comprador es invitado (agrupado por email). */
  userId: string | null;
  label: string;
  email: string;
  total: string;
  currency: string;
  orderCount: number;
};

export type DashboardMetrics = {
  ordersByStatus: OrdersByStatus[];
  needsAttention: number;
  salesBob: string;
  salesUsd: string;
  fxMissing: boolean;
  topProducts: TopProductRow[];
  topCustomers: TopCustomerRow[];
};

/** `true` si la tabla existe en el schema activo (feature-detect, AC-DASH-5/6). */
export async function tableExists(db: DB, table: string): Promise<boolean> {
  const r = await db.query<{ present: boolean }>(
    `SELECT to_regclass($1) IS NOT NULL AS present`,
    [table],
  );
  return r.rows[0]?.present === true;
}

/** Tabla + TODAS las columnas listadas: si falta una, no se consulta (nunca se asume la forma). */
async function hasColumns(db: DB, table: string, columns: readonly string[]): Promise<boolean> {
  const r = await db.query<{ present: boolean }>(
    `SELECT count(*)::int = cardinality($2::text[]) AS present
       FROM information_schema.columns
      WHERE table_schema = current_schema() AND table_name = $1
        AND column_name = ANY($2::text[])`,
    [table, columns],
  );
  return r.rows[0]?.present === true;
}

async function countOf(db: DB, sql: string, params: unknown[] = []): Promise<number> {
  const r = await db.query<{ count: number }>(sql, params);
  return r.rows[0].count;
}

/** Ventana temporal: `days` (relativa a ahora) o rango explícito `from`/`to` inclusive. */
export type MetricsWindow =
  | { kind: "days"; days: number }
  | { kind: "range"; from: string; to: string };

/**
 * Filtro SQL de ventana sobre `created_at`. Para rango, `to` se toma como día
 * calendario UTC completo (`< to + 1 día`) y `from` inclusive.
 */
export function windowSql(column: string, window: MetricsWindow, startIndex: number): {
  sql: string;
  params: unknown[];
  nextIndex: number;
} {
  if (window.kind === "days") {
    return {
      sql: `${column} >= now() - make_interval(days => $${startIndex})`,
      params: [window.days],
      nextIndex: startIndex + 1,
    };
  }
  return {
    sql: `${column} >= ($${startIndex}::date)::timestamptz
        AND ${column} < ($${startIndex + 1}::date + 1)::timestamptz`,
    params: [window.from, window.to],
    nextIndex: startIndex + 2,
  };
}

/**
 * Top 5 productos más vendidos en la ventana (pedidos pagados/fulfilling/completed).
 * Agrupa por variante y moneda: nunca suma monedas distintas.
 */
export async function readTopProducts(
  db: DB,
  window: MetricsWindow,
  limit = 5,
): Promise<TopProductRow[]> {
  const w = windowSql("o.created_at", window, 1);
  const r = await db.query<TopProductRow>(
    `SELECT oi.variant_id::text AS "variantId",
            oi.product_title AS "productTitle",
            oi.variant_name AS "variantName",
            sum(oi.quantity)::int AS quantity,
            sum(oi.line_total)::text AS total,
            o.currency::text AS currency
       FROM order_items oi
       JOIN orders o ON o.id = oi.order_id
      WHERE o.status IN ('paid', 'fulfilling', 'completed')
        AND ${w.sql}
      GROUP BY oi.variant_id, oi.product_title, oi.variant_name, o.currency
      ORDER BY sum(oi.quantity) DESC, sum(oi.line_total) DESC, oi.product_title ASC
      LIMIT $${w.nextIndex}`,
    [...w.params, limit],
  );
  return r.rows;
}

/**
 * Top 5 compradores en la ventana. Usuarios registrados se agrupan por
 * `user_id`; invitados por `guest_email`. Se agrupa también por moneda para no
 * sumar importes incomparables.
 */
export async function readTopCustomers(
  db: DB,
  window: MetricsWindow,
  limit = 5,
): Promise<TopCustomerRow[]> {
  const w = windowSql("o.created_at", window, 1);
  const r = await db.query<TopCustomerRow>(
    `WITH grouped AS (
       SELECT o.user_id::text AS user_id,
              COALESCE(u.full_name, '') AS full_name,
              COALESCE(u.email::text, o.guest_email::text) AS email,
              o.currency::text AS currency,
              sum(o.total) AS total,
              count(*)::int AS order_count
         FROM orders o
         LEFT JOIN users u ON u.id = o.user_id
        WHERE o.status IN ('paid', 'fulfilling', 'completed')
          AND ${w.sql}
        GROUP BY o.user_id, u.full_name, COALESCE(u.email::text, o.guest_email::text), o.currency
     )
     SELECT user_id AS "userId",
            CASE WHEN full_name <> '' THEN full_name ELSE email END AS label,
            email,
            total::text AS total,
            currency,
            order_count AS "orderCount"
       FROM grouped
      ORDER BY grouped.total DESC, grouped.order_count DESC, grouped.email ASC
      LIMIT $${w.nextIndex}`,
    [...w.params, limit],
  );
  return r.rows;
}

export async function readDashboardMetrics(
  db: DB,
  window: MetricsWindow,
): Promise<DashboardMetrics> {
  // Secuencial a propósito: la lectura puede recibir un `PoolClient` (una conexión),
  // donde `Promise.all` dispara queries concurrentes sobre el mismo socket.
  const w = windowSql("created_at", window, 1);
  const statuses = await db.query<OrdersByStatus>(
    `SELECT status, count(*)::int AS count
       FROM orders
      WHERE ${w.sql}
      GROUP BY status ORDER BY status`,
    w.params,
  );
  const attention = await countOf(
    db,
    `SELECT count(*)::int AS count FROM orders WHERE needs_attention`,
  );
  const sales = await db.query<{ currency: string; total: string }>(
    `SELECT currency, sum(total)::text AS total
       FROM orders
      WHERE status IN ('paid', 'fulfilling', 'completed')
        AND ${w.sql}
      GROUP BY currency`,
    w.params,
  );

  const fx = await db.query(
    `SELECT 1 AS present FROM exchange_rates
      WHERE base_currency = 'USD' AND quote_currency = 'BOB'
      ORDER BY created_at DESC, id DESC LIMIT 1`,
  );

  const salesOf = (currency: string) =>
    sales.rows.find((row) => row.currency === currency)?.total ?? "0.00";

  return {
    ordersByStatus: statuses.rows,
    needsAttention: attention,
    salesBob: salesOf("BOB"),
    salesUsd: salesOf("USD"),
    fxMissing: fx.rows.length === 0,
    topProducts: await readTopProducts(db, window),
    topCustomers: await readTopCustomers(db, window),
  };
}

/** Eliminado del dashboard por pedido del dev (S2): se conserva el tipo para no romper imports. */
export type LatestOrderRow = {
  id: string;
  publicCode: string;
  status: string;
  currency: string;
  total: string;
  needsAttention: boolean;
  createdAt: string;
};

export type RecentTicketRow = { id: string; status: string; createdAt: string };

/** Lectura legacy de `tickets` (mantenida para tests existentes, no se muestra en UI). */
export async function readRecentTickets(db: DB, limit = 5): Promise<{ status: "ok"; items: RecentTicketRow[] } | { status: "unavailable" }> {
  if (!(await hasColumns(db, "tickets", ["id", "status", "created_at"]))) {
    return { status: "unavailable" };
  }
  const r = await db.query<RecentTicketRow>(
    `SELECT id::text AS id, status, created_at::text AS "createdAt"
       FROM tickets ORDER BY created_at DESC LIMIT $1`,
    [limit],
  );
  return { status: "ok", items: r.rows };
}

/** Lectura legacy de la cola antifraude (mantenida para tests existentes). */
export async function readFraudQueue(db: DB): Promise<MetricCount> {
  if (!(await tableExists(db, "fraud_decisions"))) return { status: "unavailable" };
  return {
    status: "ok",
    count: await countOf(
      db,
      `SELECT count(*)::int AS count
         FROM fraud_decisions
        WHERE kind IN ('assessment', 'assessment_failed')
          AND outcome IN ('demora', 'retencion')`,
    ),
  };
}

export async function readLatestOrders(db: DB, limit = 5): Promise<LatestOrderRow[]> {
  const r = await db.query<LatestOrderRow>(
    `SELECT id::text AS id, public_code AS "publicCode", status, currency,
            total::text AS total, needs_attention AS "needsAttention",
            created_at::text AS "createdAt"
       FROM orders ORDER BY created_at DESC, id DESC LIMIT $1`,
    [limit],
  );
  return r.rows;
}
