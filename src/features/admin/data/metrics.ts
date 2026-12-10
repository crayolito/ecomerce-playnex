import "server-only";
import type { Pool } from "pg";

/**
 * Dashboard (AC-DASH-1..8). Todo en servidor y sin caché; el dinero sale de
 * `orders.total` congelado, separado por moneda y sumado en SQL como `numeric`
 * (`::text`), nunca float ni precio resuelto por rol. Una fuente que todavía no
 * existe (Vemper `0008`, tickets) se detecta contra el catálogo y sale
 * `unavailable`: no se inventa un 0 ni un valor plausible.
 */

type DB = Pick<Pool, "query">;

export type MetricCount =
  | { status: "ok"; count: number }
  | { status: "unavailable" };

export type ProviderBalance =
  | { status: "ok"; usd: string | null }
  | { status: "unavailable" };

export type TicketsMetric =
  | { status: "ok"; items: RecentTicketRow[] }
  | { status: "unavailable" };

export type OrdersByStatus = { status: string; count: number };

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

export type DashboardMetrics = {
  ordersByStatus: OrdersByStatus[];
  needsAttention: number;
  salesBob: string;
  salesUsd: string;
  manualOverdue: MetricCount;
  lowStock: MetricCount;
  fraudQueue: MetricCount;
  providerBalance: ProviderBalance;
  fxMissing: boolean;
  latestOrders: LatestOrderRow[];
  recentTickets: TicketsMetric;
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

async function countOf(db: DB, sql: string): Promise<number> {
  const r = await db.query<{ count: number }>(sql);
  return r.rows[0].count;
}

const MANUAL_OVERDUE_SQL = `SELECT count(*)::int AS count
   FROM order_items i
   CROSS JOIN store_settings s
  WHERE s.id = true
    AND i.fulfillment_status = 'awaiting_manual'
    AND i.updated_at <= now() - make_interval(mins => s.manual_fulfillment_alert_minutes)`;

/** Misma semántica que el índice parcial `ix_fraud_decisions_open_queue` de `0006`. */
const FRAUD_QUEUE_SQL = `SELECT count(*)::int AS count
   FROM fraud_decisions
  WHERE kind IN ('assessment', 'assessment_failed')
    AND outcome IN ('demora', 'retencion')`;

/** Cola de soporte: `tickets` no existe en las migraciones ⇒ `unavailable` hoy. */
export async function readRecentTickets(db: DB, limit = 5): Promise<TicketsMetric> {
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

/** Cola antifraude abierta (delay/hold). Sin la tabla `0006` ⇒ `unavailable`. */
export async function readFraudQueue(db: DB): Promise<MetricCount> {
  if (!(await tableExists(db, "fraud_decisions"))) return { status: "unavailable" };
  return { status: "ok", count: await countOf(db, FRAUD_QUEUE_SQL) };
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

export async function readDashboardMetrics(
  db: DB,
  { days }: { days: number },
): Promise<DashboardMetrics> {
  // Secuencial a propósito: la lectura puede recibir un `PoolClient` (una conexión),
  // donde `Promise.all` dispara queries concurrentes sobre el mismo socket.
  const statuses = await db.query<OrdersByStatus>(
    `SELECT status, count(*)::int AS count
       FROM orders
      WHERE created_at >= now() - make_interval(days => $1)
      GROUP BY status ORDER BY status`,
    [days],
  );
  const attention = await countOf(
    db,
    `SELECT count(*)::int AS count FROM orders WHERE needs_attention`,
  );
  const sales = await db.query<{ currency: string; total: string }>(
    `SELECT currency, sum(total)::text AS total
       FROM orders
      WHERE status IN ('paid', 'fulfilling', 'completed')
        AND created_at >= now() - make_interval(days => $1)
      GROUP BY currency`,
    [days],
  );
  const lowStock = await countOf(
    db,
    `SELECT count(*)::int AS count
       FROM product_variants v
       CROSS JOIN store_settings s
       LEFT JOIN LATERAL (
         SELECT count(*)::int AS available FROM stock_units u
          WHERE u.variant_id = v.id AND u.status = 'available'
       ) c ON true
      WHERE s.id = true AND v.fulfillment_type = 'own_stock' AND v.deleted_at IS NULL
        AND c.available < s.low_stock_threshold`,
  );

  const manualOverdue: MetricCount = (await hasColumns(db, "store_settings", [
    "manual_fulfillment_alert_minutes",
  ]))
    ? { status: "ok", count: await countOf(db, MANUAL_OVERDUE_SQL) }
    : { status: "unavailable" };

  let providerBalance: ProviderBalance = { status: "unavailable" };
  // Vemper `0008` aún no existe. Si agrega la columna al singleton (junto a
  // `provider_low_balance_usd`) se lee; en otra tabla sigue `unavailable` hasta cablearla.
  if (await hasColumns(db, "store_settings", ["provider_balance_last_usd"])) {
    const r = await db.query<{ usd: string | null }>(
      `SELECT provider_balance_last_usd::text AS usd FROM store_settings WHERE id = true`,
    );
    providerBalance = { status: "ok", usd: r.rows[0]?.usd ?? null };
  }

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
    manualOverdue,
    lowStock: { status: "ok", count: lowStock },
    fraudQueue: await readFraudQueue(db),
    providerBalance,
    fxMissing: fx.rows.length === 0,
    latestOrders: await readLatestOrders(db),
    recentTickets: await readRecentTickets(db),
  };
}
