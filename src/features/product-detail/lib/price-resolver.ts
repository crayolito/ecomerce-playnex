import "server-only";
import { compareAmounts } from "../../../lib/currency/money";
import type { PriceRegion } from "../../../lib/currency/region-pricing";
import { getPool } from "../../../lib/db/pool";
import {
  CATALOG_UNAVAILABLE,
  CONFIG_MISSING,
  FX_RATE_MISSING,
  PRICE_CURRENCY_INVALID,
  PRICE_MARGIN_AT_RISK,
  PRICE_MODE_INVALID,
  VARIANT_NOT_FOUND,
  VARIANT_PRICE_INCOMPLETE,
} from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import type { SessionDTO } from "../../../lib/session/types";
import { bobEquivalentFromUsd } from "../../payments/lib/money";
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
/** `manual`: fixed base. `derived`: base tied to the cost. */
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
  /** Decided by the server; omitted means foreign, like an unknown country. */
  region?: PriceRegion;
  pool?: Queryable;
};

function isUuid(value: string): boolean {
  // Stryker disable next-line ConditionalExpression: length+regex anclado son equivalentes ante prefijo/sufijo
  if (value.length !== 36) return false;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

// Fixed column names (never built from input), safe to interpolate into SQL.
const MARKUP_COLUMNS: Record<PriceRegion, Record<RoleAudience, string>> = {
  bolivia: { client: "markup_bolivia_client_pct", reseller: "markup_bolivia_reseller_pct" },
  foreign: { client: "markup_foreign_client_pct", reseller: "markup_foreign_reseller_pct" },
};
const DEFAULT_REGION: PriceRegion = "foreign";

// A fixed base is priced in the same read so listings keep their query budget.
function pricingSelect(column: string): string {
  return `v.price_base_mode AS mode,
            round(v.price_base_usd * (1 + v.${column} / 100), 2)::text AS amount,
            v.${column}::text AS margin_pct,`;
}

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
  region: PriceRegion,
): Promise<SlotRow> {
  const column = MARKUP_COLUMNS[region][audience];
  const result = await db.query<SlotRow>(
    `SELECT ${pricingSelect(column)}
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
// El precio base es siempre USD: round(x, 2) half-up, independiente del step BOB legado.
// Fixed bases use the same expression inside pricingSelect.
async function deriveAmountUsd(
  db: Queryable,
  costUsd: string,
  marginPct: string,
): Promise<string> {
  const result = await db.query<{ amount: string }>(
    `SELECT round($1::numeric * (1 + $2::numeric / 100), 2)::text AS amount`,
    [costUsd, marginPct],
  );
  return result.rows[0].amount;
}

export async function resolveUnitPrice(input: ResolvePriceInput): Promise<ResolvedUnitPrice> {
  const { variantId, session, currency } = input;
  if (!isStoreCurrency(currency)) throw new BusinessError(PRICE_CURRENCY_INVALID);
  if (!isUuid(variantId)) throw new BusinessError(VARIANT_NOT_FOUND);

  const db: Queryable = input.pool ?? getPool();
  const roleAudience = audienceFor(session);
  const slot = await loadSlot(db, variantId, roleAudience, input.region ?? DEFAULT_REGION);

  if (slot.mode !== "manual" && slot.mode !== "derived") {
    throw new BusinessError(PRICE_MODE_INVALID);
  }

  const hasCost = slot.cost_amount !== null;
  const costCurrency = slot.cost_currency as StoreCurrency | null;
  const needsCostFx = hasCost && costCurrency !== "USD";
  const needsViewFx = currency === "BOB";
  const needsFx = needsCostFx || needsViewFx;
  const rate = needsFx ? await loadLatestUsdToBobRate(db) : null;
  if (needsFx && rate === null) throw new BusinessError(FX_RATE_MISSING);

  const costInUsd = hasCost
    ? convertCostToCurrency(
        slot.cost_amount as string,
        costCurrency as StoreCurrency,
        "USD",
        needsCostFx ? rate : null,
      )
    : null;

  let amountUsd: string;
  if (slot.mode === "manual") {
    if (slot.amount === null) throw new BusinessError(VARIANT_PRICE_INCOMPLETE);
    amountUsd = slot.amount;
  } else {
    if (costInUsd === null || slot.margin_pct === null) {
      throw new BusinessError(VARIANT_PRICE_INCOMPLETE);
    }
    if (slot.margin_pct.startsWith("-")) throw new BusinessError(PRICE_MODE_INVALID);
    amountUsd = await deriveAmountUsd(db, costInUsd, slot.margin_pct);
  }

  // Piso de costo y margen mínimo se evalúan siempre en la moneda base USD.
  assertNotBelowCost(amountUsd, costInUsd);
  // D-1: sólo el slot manual se evalúa contra el margen mínimo; derived tiene margen explícito.
  if (slot.mode === "manual") {
    await assertMarginNotAtRisk(db, { amount: amountUsd, costInSameCurrency: costInUsd });
  }

  const amount = needsViewFx ? bobEquivalentFromUsd(amountUsd, rate as string) : amountUsd;
  return {
    variantId,
    amount,
    currency,
    roleAudience,
    priceMode: slot.mode,
    fxRateUsed: needsViewFx
      ? rate
      : slot.mode === "derived" && needsCostFx
        ? rate
        : null,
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
  /** Decided by the server; omitted means foreign, like an unknown country. */
  region?: PriceRegion;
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
  costInUsd: string | null;
};

/**
 * Resuelve precios de N variantes con la misma math que `resolveUnitPrice` y
 * ≤3 queries totales: (1) precio fijo o recargo + costos visibles por allowlist de columnas,
 * (2) tasa FX única si alguna variante la necesita (costo BOB o vista Bs), (3)
 * derivación SQL y margen mínimo en una sola query. Los errores de dominio son
 * por variante (no lanza); solo una moneda inválida o una falla de
 * infraestructura propagan.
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
  const region = input.region ?? DEFAULT_REGION;
  const needsViewFx = currency === "BOB";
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
    const column = MARKUP_COLUMNS[region][roleAudience];
    const slotResult = await db.query<BatchSlotRow>(
      `SELECT v.id,
              ${pricingSelect(column)}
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
    let needsFx = needsViewFx;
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
      const rowNeedsFx = hasCost && row.cost_currency !== "USD";
      if (rowNeedsFx) needsFx = true;
      candidates.push({
        id,
        row,
        mode: row.mode,
        rowNeedsFx,
        costInUsd: null,
      });
    }

    const rate = needsFx ? await loadLatestUsdToBobRate(db) : null;

    const emitPriced = (
      candidate: BatchCandidate,
      amountUsd: string,
    ): void => {
      if (needsViewFx && rate === null) {
        resultsById.set(candidate.id, error(candidate.id, FX_RATE_MISSING));
        return;
      }
      const amount = needsViewFx
        ? bobEquivalentFromUsd(amountUsd, rate as string)
        : amountUsd;
      resultsById.set(candidate.id, {
        ok: true,
        variantId: candidate.id,
        price: {
          variantId: candidate.id,
          amount,
          currency,
          roleAudience,
          priceMode: candidate.mode,
          fxRateUsed: needsViewFx
            ? rate
            : candidate.mode === "derived" && candidate.rowNeedsFx
              ? rate
              : null,
        },
      });
    };

    const sqlWork: Array<{
      candidate: BatchCandidate;
      amount: string | null;
      marginPct: string | null;
    }> = [];
    for (const candidate of candidates) {
      const { row } = candidate;
      try {
        candidate.costInUsd =
          row.cost_amount !== null
            ? convertCostToCurrency(
                row.cost_amount,
                row.cost_currency as StoreCurrency,
                "USD",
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
        if (candidate.costInUsd !== null) {
          sqlWork.push({
            candidate,
            amount: row.amount,
            marginPct: null,
          });
        } else {
          emitPriced(candidate, row.amount);
        }
      } else {
        if (candidate.costInUsd === null || row.margin_pct === null) {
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
                cost: work.candidate.costInUsd as string,
              }
            : {
                idx,
                kind: "derived" as const,
                marginPct: work.marginPct as string,
                cost: work.candidate.costInUsd as string,
              },
        ),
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
          assertNotBelowCost(row.amount, candidate.costInUsd);
          if (candidate.mode === "manual" && row.atRisk) {
            throw new BusinessError(PRICE_MARGIN_AT_RISK);
          }
          emitPriced(candidate, row.amount);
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
