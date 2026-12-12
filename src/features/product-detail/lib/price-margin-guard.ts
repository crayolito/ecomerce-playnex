import "server-only";
import { CONFIG_MISSING, PRICE_MARGIN_AT_RISK } from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import type { Queryable } from "./price-fx";

/**
 * D-1 (specs/admin-proveedores): un precio `manual` con costo conocido no puede venderse por
 * debajo de `costo × (1 + min_margin_pct/100)`. El cálculo vive en SQL (`numeric` de PG) para no
 * duplicar la aritmética del resolver; acá sólo se interpreta el resultado.
 *
 * `derived` no se evalúa: su margen es explícito en el slot.
 */
export type MarginRisk = {
  /** `store_settings.min_margin_pct` vigente. */
  minMarginPct: string;
  /** Monto mínimo vendible = costo en la moneda del slot × (1 + margen/100). */
  minimumAmount: string;
  /** Cuánto falta para llegar al mínimo (mínimo − monto); negativo si sobra. */
  difference: string;
  atRisk: boolean;
};

type RiskRow = {
  min_margin_pct: string;
  minimum_amount: string;
  difference: string;
  at_risk: boolean;
};

export async function evaluateMarginRisk(
  db: Queryable,
  input: { amount: string; costInSameCurrency: string },
): Promise<MarginRisk> {
  const result = await db.query<RiskRow>(
    `SELECT s.min_margin_pct::text AS min_margin_pct,
            round(costo.minimum, 4)::text AS minimum_amount,
            round(costo.minimum - $1::numeric, 4)::text AS difference,
            ($1::numeric < costo.minimum) AS at_risk
       FROM store_settings s
      CROSS JOIN LATERAL (
        SELECT $2::numeric * (1 + s.min_margin_pct / 100) AS minimum
      ) AS costo
      WHERE s.id = true`,
    [input.amount, input.costInSameCurrency],
  );
  const row = result.rows[0];
  if (!row) throw new BusinessError(CONFIG_MISSING);
  return {
    minMarginPct: row.min_margin_pct,
    minimumAmount: row.minimum_amount,
    difference: row.difference,
    atRisk: row.at_risk,
  };
}

/** Fail-closed por slot: si el manual queda bajo el margen mínimo, ESE slot no resuelve. */
export async function assertMarginNotAtRisk(
  db: Queryable,
  input: { amount: string; costInSameCurrency: string | null },
): Promise<void> {
  // Sin costo conocido no hay margen que proteger (el piso de costo tampoco aplica).
  if (input.costInSameCurrency === null) return;
  const risk = await evaluateMarginRisk(db, {
    amount: input.amount,
    costInSameCurrency: input.costInSameCurrency,
  });
  if (risk.atRisk) throw new BusinessError(PRICE_MARGIN_AT_RISK);
}
