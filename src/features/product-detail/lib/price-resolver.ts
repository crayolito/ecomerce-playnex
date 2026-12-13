import "server-only";
import { getPool } from "../../../lib/db/pool";
import {
  PRICE_CURRENCY_INVALID,
  PRICE_MODE_INVALID,
  VARIANT_NOT_FOUND,
  VARIANT_PRICE_INCOMPLETE,
} from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import type { SessionDTO } from "../../../lib/session/types";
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
