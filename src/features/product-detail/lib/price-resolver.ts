import "server-only";
import { compareAmounts } from "../../../lib/currency/money";
import { getPool } from "../../../lib/db/pool";
import {
  CATALOG_UNAVAILABLE,
  CONFIG_MISSING,
  PRICE_CURRENCY_INVALID,
  PRICE_MARGIN_AT_RISK,
  PRICE_MODE_INVALID,
  VARIANT_NOT_FOUND,
  VARIANT_PRICE_INCOMPLETE,
} from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import type { SessionDTO } from "../../../lib/session/types";
import { evaluatePriceBatchSql } from "./price-batch-sql";
import { assertNotBelowCost } from "./price-floor";
import { assertMarginNotAtRisk } from "./price-margin-guard";
import {
  convertCostToCurrency,
  loadLatestUsdToBobRate,
  type Queryable,
  type StoreCurrency,
} from "./price-fx";

export type { StoreCurrency } from "./price-fx";
export type RoleAudience = "client" | "reseller";
export type PriceSlotMode = "manual" | "derived";

export type ResolvedUnitPrice = {
  variantId: string;
  amount: string;
  currency: StoreCurrency;
  roleAudience: RoleAudience;
  priceMode: PriceSlotMode;
  fxRateUsed: string | null;
};

export type ResolvePriceInput = {
  variantId: string;
  session: SessionDTO | null;
  /** Llega sin validar desde el request: la frontera es este resolver. */
  currency: string;
  pool?: Queryable;
};

function isUuid(value: string): boolean {
  // Stryker disable next-line ConditionalExpression: length+regex anclado son equivalentes ante prefijo/sufijo
  if (value.length !== 36) return false;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

// Nombres de columna fijos (nunca derivados de input) para poder interpolarlos en el SQL.
const SLOT_COLUMNS = {
  client_BOB: { mode: "price_client_bob_mode", amount: "price_client_bob_amount", margin: "price_client_bob_margin_pct" },
  client_USD: { mode: "price_client_usd_mode", amount: "price_client_usd_amount", margin: "price_client_usd_margin_pct" },
  reseller_BOB: { mode: "price_reseller_bob_mode", amount: "price_reseller_bob_amount", margin: "price_reseller_bob_margin_pct" },
  reseller_USD: { mode: "price_reseller_usd_mode", amount: "price_reseller_usd_amount", margin: "price_reseller_usd_margin_pct" },
} as const;

type SlotRow = {
  mode: string;
  amount: string | null;
  margin_pct: string | null;
  cost_amount: string | null;
  cost_currency: StoreCurrency | null;
};

function isStoreCurrency(value: string): value is StoreCurrency {
  return value === "BOB" || value === "USD";
}

function audienceFor(session: SessionDTO | null): RoleAudience {
  return session?.role === "reseller" ? "reseller" : "client";
}

async function loadSlot(
  db: Queryable,
  variantId: string,
  audience: RoleAudience,
  currency: StoreCurrency,
): Promise<SlotRow> {
  const cols = SLOT_COLUMNS[`${audience}_${currency}`];
  const result = await db.query<SlotRow>(
    `SELECT v.${cols.mode} AS mode,
            v.${cols.amount}::text AS amount,
            v.${cols.margin}::text AS margin_pct,
            v.cost_amount::text AS cost_amount,
            v.cost_currency AS cost_currency
     FROM product_variants v
     JOIN products p ON p.id = v.product_id
     WHERE v.id = $1
       AND v.deleted_at IS NULL AND v.is_enabled
       AND p.deleted_at IS NULL AND p.status = 'active'`,
    [variantId],
  );
  const row = result.rows[0];
  if (!row) throw new BusinessError(VARIANT_NOT_FOUND);
  return row;
}

// El redondeo vive en SQL para no duplicar la aritmética de las funciones de PG.
// D8: BOB usa round_up_to_step; USD va al centavo con round(x, 2) (half-up),
// independiente del step BOB. Los manuales nunca pasan por acá.
async function deriveAmount(
  db: Queryable,
  cost: string,
  marginPct: string,
  currency: StoreCurrency,
): Promise<string> {
  const result = await db.query<{ amount: string }>(
    `SELECT (CASE WHEN $3::text = 'USD'
              THEN round($1::numeric * (1 + $2::numeric / 100), 2)
              ELSE round_up_to_step(
                     $1::numeric * (1 + $2::numeric / 100),
                     (SELECT price_rounding_step FROM store_settings)
                   )
            END)::text AS amount`,
    [cost, marginPct, currency],
  );
  return result.rows[0].amount;
}

export async function resolveUnitPrice(input: ResolvePriceInput): Promise<ResolvedUnitPrice> {
  const { variantId, session, currency } = input;
  if (!isStoreCurrency(currency)) throw new BusinessError(PRICE_CURRENCY_INVALID);
  if (!isUuid(variantId)) throw new BusinessError(VARIANT_NOT_FOUND);

  const db: Queryable = input.pool ?? getPool();
  const roleAudience = audienceFor(session);
  const slot = await loadSlot(db, variantId, roleAudience, currency);

  if (slot.mode !== "manual" && slot.mode !== "derived") {
    throw new BusinessError(PRICE_MODE_INVALID);
  }

  // needsFx solo si hay costo Y la moneda del costo difiere del slot.
  const hasCost = slot.cost_amount !== null;
  const needsFx = hasCost && slot.cost_currency !== currency;
  const rate = needsFx ? await loadLatestUsdToBobRate(db) : null;
  const costInCurrency = hasCost
    ? convertCostToCurrency(
        slot.cost_amount as string,
        slot.cost_currency as StoreCurrency,
        currency,
        rate,
      )
    : null;

  let amount: string;
  if (slot.mode === "manual") {
    if (slot.amount === null) throw new BusinessError(VARIANT_PRICE_INCOMPLETE);
    amount = slot.amount;
  } else {
    if (costInCurrency === null || slot.margin_pct === null) {
      throw new BusinessError(VARIANT_PRICE_INCOMPLETE);
    }
    if (slot.margin_pct.startsWith("-")) throw new BusinessError(PRICE_MODE_INVALID);
    amount = await deriveAmount(db, costInCurrency, slot.margin_pct, currency);
  }

  assertNotBelowCost(amount, costInCurrency);
  // D-1: sólo el slot manual se evalúa contra el margen mínimo; derived tiene margen explícito.
  if (slot.mode === "manual") {
    await assertMarginNotAtRisk(db, { amount, costInSameCurrency: costInCurrency });
  }

  return {
    variantId,
    amount,
    currency,
    roleAudience,
    priceMode: slot.mode,
    fxRateUsed: slot.mode === "derived" && needsFx ? rate : null,
  };
}

export type BatchPriceResult =
  | { ok: true; variantId: string; price: ResolvedUnitPrice }
  | { ok: false; variantId: string; code: string };

export type ResolvePricesBatchInput = {
  variantIds: readonly string[];
  session: SessionDTO | null;
  /** Llega sin validar desde el request: la frontera es este resolver. */
  currency: string;
  db: Queryable;
};

type BatchSlotRow = {
  id: string;
  mode: string;
  amount: string | null;
  margin_pct: string | null;
  cost_amount: string | null;
  cost_currency: StoreCurrency | null;
};

type BatchCandidate = {
  id: string;
  row: BatchSlotRow;
  mode: PriceSlotMode;
  rowNeedsFx: boolean;
  costInCurrency: string | null;
};

/**
 * Resuelve precios de N variantes con la misma math que `resolveUnitPrice` y
 * ≤3 queries totales: (1) slots + costos visibles por allowlist de columnas,
 * (2) tasa FX única si alguna variante la necesita, (3) derivación SQL y margen
 * mínimo en una sola query. Los errores de dominio son por variante (no lanza);
 * solo una moneda inválida o una falla de infraestructura propagan.
 */
export async function resolveUnitPricesBatch(
  input: ResolvePricesBatchInput,
): Promise<BatchPriceResult[]> {
  const { variantIds, session, currency, db } = input;
  if (!isStoreCurrency(currency)) {
    throw new BusinessError(PRICE_CURRENCY_INVALID);
  }
  if (variantIds.length === 0) return [];

  const roleAudience = audienceFor(session);
  const uniqueIds = [...new Set(variantIds)];
  const resultsById = new Map<string, BatchPriceResult>();
  const error = (variantId: string, code: string): BatchPriceResult => ({
    ok: false,
    variantId,
    code,
  });

  const validIds: string[] = [];
  for (const id of uniqueIds) {
    if (isUuid(id)) validIds.push(id);
    else resultsById.set(id, error(id, VARIANT_NOT_FOUND));
  }

  if (validIds.length > 0) {
    const cols = SLOT_COLUMNS[`${roleAudience}_${currency}`];
    const slotResult = await db.query<BatchSlotRow>(
      `SELECT v.id,
              v.${cols.mode} AS mode,
              v.${cols.amount}::text AS amount,
              v.${cols.margin}::text AS margin_pct,
              v.cost_amount::text AS cost_amount,
              v.cost_currency AS cost_currency
       FROM product_variants v
       JOIN products p ON p.id = v.product_id
       WHERE v.id = ANY($1::uuid[])
         AND v.deleted_at IS NULL AND v.is_enabled
         AND p.deleted_at IS NULL AND p.status = 'active'`,
      [validIds],
    );
    const rowById = new Map(slotResult.rows.map((row) => [row.id, row]));

    const candidates: BatchCandidate[] = [];
    let needsFx = false;
    for (const id of validIds) {
      const row = rowById.get(id);
      if (!row) {
        resultsById.set(id, error(id, VARIANT_NOT_FOUND));
        continue;
      }
      if (row.mode !== "manual" && row.mode !== "derived") {
        resultsById.set(id, error(id, PRICE_MODE_INVALID));
        continue;
      }
      const hasCost = row.cost_amount !== null;
      const rowNeedsFx = hasCost && row.cost_currency !== currency;
      if (rowNeedsFx) needsFx = true;
      candidates.push({
        id,
        row,
        mode: row.mode,
        rowNeedsFx,
        costInCurrency: null,
      });
    }

    const rate = needsFx ? await loadLatestUsdToBobRate(db) : null;

    const sqlWork: Array<{
      candidate: BatchCandidate;
      amount: string | null;
      marginPct: string | null;
    }> = [];
    for (const candidate of candidates) {
      const { row } = candidate;
      try {
        candidate.costInCurrency =
          row.cost_amount !== null
            ? convertCostToCurrency(
                row.cost_amount,
                row.cost_currency as StoreCurrency,
                currency,
                candidate.rowNeedsFx ? rate : null,
              )
            : null;
      } catch (cause) {
        if (cause instanceof BusinessError) {
          resultsById.set(candidate.id, error(candidate.id, cause.code));
          continue;
        }
        throw cause;
      }

      if (candidate.mode === "manual") {
        if (row.amount === null) {
          resultsById.set(
            candidate.id,
            error(candidate.id, VARIANT_PRICE_INCOMPLETE),
          );
          continue;
        }
        if (candidate.costInCurrency !== null) {
          sqlWork.push({
            candidate,
            amount: row.amount,
            marginPct: null,
          });
        } else {
          resultsById.set(candidate.id, {
            ok: true,
            variantId: candidate.id,
            price: {
              variantId: candidate.id,
              amount: row.amount,
              currency,
              roleAudience,
              priceMode: candidate.mode,
              fxRateUsed: null,
            },
          });
        }
      } else {
        if (candidate.costInCurrency === null || row.margin_pct === null) {
          resultsById.set(
            candidate.id,
            error(candidate.id, VARIANT_PRICE_INCOMPLETE),
          );
          continue;
        }
        if (row.margin_pct.startsWith("-")) {
          resultsById.set(candidate.id, error(candidate.id, PRICE_MODE_INVALID));
          continue;
        }
        sqlWork.push({
          candidate,
          amount: null,
          marginPct: row.margin_pct,
        });
      }
    }

    if (sqlWork.length > 0) {
      const sqlRows = await evaluatePriceBatchSql(
        db,
        sqlWork.map((work, idx) =>
          work.candidate.mode === "manual"
            ? {
                idx,
                kind: "manual" as const,
                amount: work.amount as string,
                cost: work.candidate.costInCurrency as string,
              }
            : {
                idx,
                kind: "derived" as const,
                marginPct: work.marginPct as string,
                cost: work.candidate.costInCurrency as string,
              },
        ),
        currency,
      );

      for (let idx = 0; idx < sqlWork.length; idx += 1) {
        const work = sqlWork[idx];
        const candidate = work.candidate;
        const row = sqlRows.get(idx);
        if (!row) {
          resultsById.set(candidate.id, error(candidate.id, CONFIG_MISSING));
          continue;
        }
        if (row.amount === null) {
          resultsById.set(
            candidate.id,
            error(candidate.id, VARIANT_PRICE_INCOMPLETE),
          );
          continue;
        }
        try {
          assertNotBelowCost(row.amount, candidate.costInCurrency);
          if (candidate.mode === "manual" && row.atRisk) {
            throw new BusinessError(PRICE_MARGIN_AT_RISK);
          }
          resultsById.set(candidate.id, {
            ok: true,
            variantId: candidate.id,
            price: {
              variantId: candidate.id,
              amount: row.amount,
              currency,
              roleAudience,
              priceMode: candidate.mode,
              fxRateUsed:
                candidate.mode === "derived" && candidate.rowNeedsFx
                  ? rate
                  : null,
            },
          });
        } catch (cause) {
          if (cause instanceof BusinessError) {
            resultsById.set(candidate.id, error(candidate.id, cause.code));
            continue;
          }
          throw cause;
        }
      }
    }
  }

  return variantIds.map((id) => {
    const result = resultsById.get(id);
    return result ?? error(id, VARIANT_NOT_FOUND);
  });
}

export type LowestDisplayPrice =
  | { ok: true; amount: string; currency: StoreCurrency; isFrom: boolean }
  | { ok: false; code: string };

/** "Desde" = el menor importe resuelto; `isFrom:false` si todos los montos son iguales. */
export function pickLowestDisplayPrice(
  results: readonly BatchPriceResult[],
): LowestDisplayPrice {
  const priced = results.filter(
    (result): result is Extract<BatchPriceResult, { ok: true }> => result.ok,
  );
  if (priced.length === 0) {
    const firstError = results.find(
      (result): result is Extract<BatchPriceResult, { ok: false }> =>
        !result.ok,
    );
    return { ok: false, code: firstError?.code ?? CATALOG_UNAVAILABLE };
  }

  let lowest = priced[0].price;
  let allEqual = true;
  for (const { price } of priced.slice(1)) {
    const order = compareAmounts(price.amount, lowest.amount);
    if (order !== 0) allEqual = false;
    if (order < 0) lowest = price;
  }
  return {
    ok: true,
    amount: lowest.amount,
    currency: lowest.currency,
    isFrom: !allEqual,
  };
}
