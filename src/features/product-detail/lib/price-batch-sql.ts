import "server-only";
import type { Queryable } from "./price-fx";

export type PriceBatchSqlItem =
  | {
      idx: number;
      kind: "derived";
      marginPct: string;
      cost: string;
    }
  | {
      idx: number;
      kind: "manual";
      amount: string;
      cost: string;
    };

export type PriceBatchSqlResult = {
  amount: string | null;
  atRisk: boolean | null;
};

/**
 * Resuelve en UNA query la derivación de montos `derived` en USD base (misma
 * aritmética SQL que `deriveAmountUsd`: `round(...,2)` half-up) y el margen
 * mínimo de los `manual` con costo (mismo cálculo que `evaluateMarginRisk`:
 * `amount < cost * (1 + min_margin_pct/100)`). Los costos ya convertidos a USD
 * llegan desde el resolver (`convertCostToCurrency`).
 */
export async function evaluatePriceBatchSql(
  db: Queryable,
  items: readonly PriceBatchSqlItem[],
): Promise<Map<number, PriceBatchSqlResult>> {
  const result = new Map<number, PriceBatchSqlResult>();
  if (items.length === 0) return result;

  const idxs = items.map((item) => item.idx);
  const kinds = items.map((item) => item.kind);
  const amounts = items.map((item) =>
    item.kind === "manual" ? item.amount : null,
  );
  const margins = items.map((item) =>
    item.kind === "derived" ? item.marginPct : null,
  );
  const costs = items.map((item) => item.cost);

  const rows = await db.query<{
    idx: number;
    amount: string | null;
    at_risk: boolean | null;
  }>(
    `WITH input(idx, kind, amount, margin_pct, cost) AS (
       SELECT *
       FROM unnest(
         $1::int[],
         $2::text[],
         $3::text[],
         $4::text[],
         $5::text[]
       )
     ),
     prepared AS (
       SELECT idx,
              kind,
              NULLIF(amount, '')::numeric AS amount_num,
              NULLIF(margin_pct, '')::numeric AS margin_num,
              NULLIF(cost, '')::numeric AS cost_num
       FROM input
     ),
     calc AS (
       SELECT idx,
              kind,
              cost_num,
              CASE
                WHEN kind = 'derived' THEN round(cost_num * (1 + margin_num / 100), 2)
                ELSE amount_num
              END AS resolved_amount
       FROM prepared
     )
     SELECT c.idx,
            c.resolved_amount::text AS amount,
            CASE WHEN c.kind = 'manual' AND c.cost_num IS NOT NULL
                 THEN (c.resolved_amount < c.cost_num * (1 + s.min_margin_pct / 100))
                 ELSE false
            END AS at_risk
     FROM calc c
     CROSS JOIN store_settings s
     WHERE s.id = true
     ORDER BY c.idx`,
    [idxs, kinds, amounts, margins, costs],
  );

  for (const row of rows.rows) {
    result.set(row.idx, { amount: row.amount, atRisk: row.at_risk });
  }
  return result;
}
