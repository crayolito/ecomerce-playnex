import "server-only";
import type { Pool } from "pg";
import {
  PAYMENT_SECTION_SLUGS,
  type PaymentSectionKey,
} from "../lib/payment-section-routes";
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

/** Fila allowlist de recarga de saldo confirmada (compra de saldo por Binance). */
export type WalletTopupRow = {
  topupId: string;
  noteCode: string;
  amountBob: string;
  baseUsdt: string;
  status: string;
  confirmedAt: string;
};

export const PAID_PRODUCTS_PAGE_SIZE = 25;

const PAID_ORDER_STATUSES = "('paid', 'fulfilling', 'completed')";
const CONFIRMED_TOPUP_STATUSES = "('confirmed', 'late_confirmed')";

export type SortDir = "asc" | "desc";

/** Filtros/orden validados por la capa de aplicación para la tabla de productos. */
export type PaidProductsTableFilter = {
  q: string;
  sort: "productTitle" | "quantity" | "revenueBob" | "costBob" | "profitBob" | null;
  dir: SortDir;
  cost: Array<"has" | "none">;
  /** Códigos de método; "none" representa `method_code IS NULL`. */
  methods: string[];
};

export type WalletTopupsTableFilter = {
  q: string;
  sort: "confirmedAt" | "noteCode" | "baseUsdt" | "amountBob" | "status" | null;
  dir: SortDir;
  statuses: Array<"confirmed" | "late_confirmed">;
};

/** Escapa `%`, `_` y `\` para usar con `ILIKE ... ESCAPE '\'`. */
function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (match) => `\\${match}`);
}

/** Condiciones extra del CTE `scoped` para productos filtrados (params desde `idx`). */
function productWhereClauses(
  filter: PaidProductsTableFilter | undefined,
  params: unknown[],
  idx: number,
): string {
  const clauses: string[] = [];
  const q = filter?.q.trim() ?? "";
  if (q) {
    params.push(`%${escapeLike(q)}%`);
    clauses.push(
      `(oi.product_title ILIKE $${idx} ESCAPE '\\' OR COALESCE(oi.variant_name, '') ILIKE $${idx} ESCAPE '\\')`,
    );
    idx += 1;
  }
  const methods = filter?.methods ?? [];
  if (methods.length > 0) {
    const hasNone = methods.includes("none");
    const codes = methods.filter((code) => code !== "none");
    const parts: string[] = [];
    if (codes.length > 0) {
      params.push(codes);
      parts.push(`p.method_code = ANY($${idx}::text[])`);
      idx += 1;
    }
    if (hasNone) parts.push("p.method_code IS NULL");
    clauses.push(`(${parts.join(" OR ")})`);
  }
  return clauses.length > 0 ? `AND ${clauses.join(" AND ")}` : "";
}

/** Filtro de la faceta Costo sobre el grupo ya agregado (`cost_bob`). */
function costFacetCondition(cost: Array<"has" | "none"> | undefined): string {
  if (!cost || cost.length !== 1) return "";
  return cost[0] === "has" ? "cost_bob IS NOT NULL" : "cost_bob IS NULL";
}

function productSortSql(
  sort: PaidProductsTableFilter["sort"] | undefined,
  dir: SortDir | undefined,
  variant: "grouped" | "final",
): string {
  const key = sort ?? "quantity";
  const effectiveDir = sort ? (dir === "desc" ? "desc" : "asc") : "desc";
  const grouped: Record<string, string> = {
    productTitle: "product_title",
    quantity: "quantity",
    revenueBob: "revenue_bob",
    costBob: "cost_bob",
    profitBob:
      "CASE WHEN cost_bob IS NULL THEN NULL ELSE round(revenue_bob - cost_bob, 2) END",
  };
  const final: Record<string, string> = {
    productTitle: "r.product_title",
    quantity: "r.quantity",
    revenueBob: "r.revenue_bob",
    costBob: "r.cost_bob",
    profitBob: "\"profitBob\"",
  };
  const expr = (variant === "grouped" ? grouped : final)[key] ?? grouped.quantity;
  const nulls = key === "costBob" || key === "profitBob" ? " NULLS LAST" : "";
  const tie =
    variant === "grouped"
      ? "variant_name ASC, COALESCE(method_code, '') ASC"
      : "r.variant_name ASC, COALESCE(r.method_code, '') ASC";
  const tieRest =
    key === "productTitle"
      ? tie
      : variant === "grouped"
        ? `product_title ASC, ${tie}`
        : `r.product_title ASC, ${tie}`;
  return `${expr} ${effectiveDir.toUpperCase()}${nulls}, ${tieRest}`;
}

function walletTopupWhereClauses(
  filter: WalletTopupsTableFilter | undefined,
  params: unknown[],
  idx: number,
): string {
  const clauses: string[] = [];
  const q = filter?.q.trim() ?? "";
  if (q) {
    params.push(`%${escapeLike(q)}%`);
    clauses.push(`t.note_code ILIKE $${idx} ESCAPE '\\'`);
    idx += 1;
  }
  const statuses = filter?.statuses ?? [];
  if (statuses.length > 0) {
    params.push(statuses);
    clauses.push(`t.status = ANY($${idx}::text[])`);
    idx += 1;
  }
  return clauses.length > 0 ? `AND ${clauses.join(" AND ")}` : "";
}

function walletTopupSortSql(
  sort: WalletTopupsTableFilter["sort"] | undefined,
  dir: SortDir | undefined,
): string {
  const key = sort ?? "confirmedAt";
  const effectiveDir = sort ? (dir === "desc" ? "desc" : "asc") : "desc";
  const expressions: Record<string, string> = {
    confirmedAt: "COALESCE(t.confirmed_at, t.created_at)",
    noteCode: "t.note_code",
    baseUsdt: "t.base_usdt",
    amountBob: "t.amount_bob",
    status: "t.status",
  };
  const expr = expressions[key] ?? expressions.confirmedAt;
  return `${expr} ${effectiveDir.toUpperCase()} NULLS LAST, t.id DESC`;
}

/** Secciones fijas de `/admin/pagos`; cualquier otro método cae en `other`. */
export const PAYMENT_SECTION_KEYS = Object.keys(PAYMENT_SECTION_SLUGS) as PaymentSectionKey[];
export type { PaymentSectionKey };

export type PaidProductsBySectionRow = PaidProductRow & {
  sectionKey: PaymentSectionKey;
};

const SECTION_BUCKET_SQL = `CASE p.method_code
  WHEN 'binance_pay' THEN 'binance_pay'
  WHEN 'qr_bob' THEN 'qr_bob'
  WHEN 'wallet' THEN 'wallet'
  ELSE 'other'
END`;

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

/** Cantidad y total en Bs de recargas de saldo confirmadas en la ventana. */
export async function readWalletTopupsSummary(
  db: DB,
  window: MetricsWindow,
): Promise<{ count: number; totalBob: string }> {
  const w = windowSql("COALESCE(t.confirmed_at, t.created_at)", window, 1);
  const r = await db.query<{ count: number; totalBob: string }>(
    `SELECT count(*)::int AS count,
            COALESCE(sum(t.amount_bob), 0)::numeric(14,2)::text AS "totalBob"
       FROM wallet_topups t
      WHERE t.status IN ${CONFIRMED_TOPUP_STATUSES}
        AND ${w.sql}`,
    w.params,
  );
  return r.rows[0] ?? { count: 0, totalBob: "0.00" };
}

/** Últimas recargas de saldo confirmadas de la ventana (límite acotado). */
export async function readWalletTopups(
  db: DB,
  window: MetricsWindow,
  limit: number,
): Promise<WalletTopupRow[]> {
  const w = windowSql("COALESCE(t.confirmed_at, t.created_at)", window, 1);
  const r = await db.query<WalletTopupRow>(
    `SELECT t.id::text AS "topupId",
            t.note_code AS "noteCode",
            t.amount_bob::numeric(14,2)::text AS "amountBob",
            t.base_usdt::numeric(14,2)::text AS "baseUsdt",
            t.status AS status,
            COALESCE(t.confirmed_at, t.created_at)::text AS "confirmedAt"
       FROM wallet_topups t
      WHERE t.status IN ${CONFIRMED_TOPUP_STATUSES}
        AND ${w.sql}
      ORDER BY COALESCE(t.confirmed_at, t.created_at) DESC, t.id DESC
      LIMIT $${w.nextIndex}`,
    [...w.params, limit],
  );
  return r.rows;
}

/** Total de recargas de saldo confirmadas que cumplen filtros (para paginar). */
export async function countWalletTopups(
  db: DB,
  window: MetricsWindow,
  filter?: WalletTopupsTableFilter,
): Promise<number> {
  const w = windowSql("COALESCE(t.confirmed_at, t.created_at)", window, 1);
  const extra: unknown[] = [];
  const whereExtra = walletTopupWhereClauses(filter, extra, w.nextIndex);
  const r = await db.query<{ total: number }>(
    `SELECT count(*)::int AS total
       FROM wallet_topups t
      WHERE t.status IN ${CONFIRMED_TOPUP_STATUSES}
        AND ${w.sql}
        ${whereExtra}`,
    [...w.params, ...extra],
  );
  return r.rows[0]?.total ?? 0;
}

/** Página de recargas confirmadas con filtros, orden y offset en SQL. */
export async function readWalletTopupsPage(
  db: DB,
  window: MetricsWindow,
  page: { limit: number; offset: number },
  filter?: WalletTopupsTableFilter,
): Promise<WalletTopupRow[]> {
  const w = windowSql("COALESCE(t.confirmed_at, t.created_at)", window, 1);
  const extra: unknown[] = [];
  const whereExtra = walletTopupWhereClauses(filter, extra, w.nextIndex);
  const limitParam = w.nextIndex + extra.length;
  const orderSql = walletTopupSortSql(filter?.sort, filter?.dir);
  const r = await db.query<WalletTopupRow>(
    `SELECT t.id::text AS "topupId",
            t.note_code AS "noteCode",
            t.amount_bob::numeric(14,2)::text AS "amountBob",
            t.base_usdt::numeric(14,2)::text AS "baseUsdt",
            t.status AS status,
            COALESCE(t.confirmed_at, t.created_at)::text AS "confirmedAt"
       FROM wallet_topups t
      WHERE t.status IN ${CONFIRMED_TOPUP_STATUSES}
        AND ${w.sql}
        ${whereExtra}
      ORDER BY ${orderSql}
      LIMIT $${limitParam} OFFSET $${limitParam + 1}`,
    [...w.params, ...extra, page.limit, page.offset],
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

/** Cantidad de grupos producto+variante+método por cada sección fija. */
export async function countPaidProductsBySection(
  db: DB,
  window: MetricsWindow,
  filter?: PaidProductsTableFilter,
): Promise<Record<PaymentSectionKey, number>> {
  const w = windowSql("COALESCE(p.confirmed_at, o.paid_at, o.created_at)", window, 1);
  const extra: unknown[] = [];
  const whereExtra = productWhereClauses(filter, extra, w.nextIndex);
  const costCondition = costFacetCondition(filter?.cost);
  const costWhere = costCondition === "" ? "" : `WHERE ${costCondition}`;
  const r = await db.query<{ section_key: PaymentSectionKey; total: number }>(
    `WITH scoped AS (
       SELECT ${SECTION_BUCKET_SQL} AS section_key,
              p.method_code,
              oi.variant_id,
              oi.product_title,
              oi.variant_name,
              CASE
                WHEN oi.cost_bob IS NULL THEN NULL
                ELSE round(oi.cost_bob * oi.quantity, 2)
              END AS cost_bob_total
         FROM order_items oi
         JOIN orders o ON o.id = oi.order_id
         LEFT JOIN payments p ON p.order_id = o.id AND p.status = 'confirmed'
        WHERE o.status IN ${PAID_ORDER_STATUSES}
          AND ${w.sql}
          ${whereExtra}
     ), grouped AS (
       SELECT section_key,
              variant_id,
              product_title,
              variant_name,
              method_code,
              CASE
                WHEN bool_and(cost_bob_total IS NOT NULL) THEN round(sum(cost_bob_total), 2)
                ELSE NULL
              END AS cost_bob
         FROM scoped
        GROUP BY section_key, variant_id, product_title, variant_name, method_code
     )
     SELECT section_key, count(*)::int AS total
       FROM grouped
       ${costWhere}
      GROUP BY section_key`,
    [...w.params, ...extra],
  );
  const counts: Record<PaymentSectionKey, number> = {
    binance_pay: 0,
    qr_bob: 0,
    wallet: 0,
    other: 0,
  };
  r.rows.forEach((row) => {
    counts[row.section_key] = row.total;
  });
  return counts;
}

/**
 * Filas paginadas por sección en UNA sola query: se rankea cada grupo por
 * bucket (`ROW_NUMBER() OVER (PARTITION BY bucket)`) y se corta por el offset
 * de cada sección. Query fija sin importar cuántos métodos existan.
 */
export async function readPaidProductsBySectionPages(
  db: DB,
  window: MetricsWindow,
  input: {
    limit: number;
    offsets: Record<PaymentSectionKey, number>;
    filter?: PaidProductsTableFilter;
  },
): Promise<PaidProductsBySectionRow[]> {
  const w = windowSql("COALESCE(p.confirmed_at, o.paid_at, o.created_at)", window, 1);
  const extra: unknown[] = [];
  const whereExtra = productWhereClauses(input.filter, extra, w.nextIndex);
  const costCondition = costFacetCondition(input.filter?.cost);
  const costWhere = costCondition === "" ? "" : `WHERE ${costCondition}`;
  const limitParam = w.nextIndex + extra.length;
  const offsetBase = limitParam + 1;
  const groupedOrder = productSortSql(input.filter?.sort, input.filter?.dir, "grouped");
  const finalOrder = productSortSql(input.filter?.sort, input.filter?.dir, "final");
  const r = await db.query<Omit<PaidProductsBySectionRow, "sectionKey"> & { section_key: PaymentSectionKey }>(
    `WITH scoped AS (
       SELECT oi.variant_id,
              oi.product_title,
              oi.variant_name,
              p.method_code,
              ${SECTION_BUCKET_SQL} AS section_key,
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
          ${whereExtra}
     ), grouped AS (
       SELECT variant_id,
              product_title,
              variant_name,
              method_code,
              section_key,
              sum(quantity)::int AS quantity,
              sum(revenue_bob) AS revenue_bob,
              CASE
                WHEN bool_and(cost_bob_total IS NOT NULL) THEN round(sum(cost_bob_total), 2)
                ELSE NULL
              END AS cost_bob
         FROM scoped
        GROUP BY variant_id, product_title, variant_name, method_code, section_key
     ), ranked AS (
       SELECT variant_id,
              product_title,
              variant_name,
              method_code,
              section_key,
              quantity,
              revenue_bob,
              cost_bob,
              row_number() OVER (
                PARTITION BY section_key
                ORDER BY ${groupedOrder}
              ) AS rn
         FROM grouped
         ${costWhere}
     ), section_offsets AS (
       SELECT *
         FROM (VALUES
           ('binance_pay', $${offsetBase}::int),
           ('qr_bob', $${offsetBase + 1}::int),
           ('wallet', $${offsetBase + 2}::int),
           ('other', $${offsetBase + 3}::int)
         ) AS t(section_key, off)
     )
     SELECT r.variant_id::text AS "variantId",
            r.product_title AS "productTitle",
            r.variant_name AS "variantName",
            r.method_code AS "methodCode",
            r.section_key AS section_key,
            r.quantity,
            round(r.revenue_bob, 2)::text AS "revenueBob",
            r.cost_bob::text AS "costBob",
            CASE
              WHEN r.cost_bob IS NULL THEN NULL
              ELSE round(r.revenue_bob - r.cost_bob, 2)::text
            END AS "profitBob"
       FROM ranked r
       JOIN section_offsets so ON so.section_key = r.section_key
      WHERE r.rn > so.off
        AND r.rn <= so.off + $${limitParam}::int
      ORDER BY r.section_key ASC,
               ${finalOrder}`,
    [
      ...w.params,
      ...extra,
      input.limit,
      input.offsets.binance_pay,
      input.offsets.qr_bob,
      input.offsets.wallet,
      input.offsets.other,
    ],
  );
  return r.rows.map(({ section_key, ...row }) => ({
    ...row,
    sectionKey: section_key,
  }));
}
