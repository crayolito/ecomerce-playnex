import "server-only";
import {
  FX_RATE_MISSING,
  VARIANT_NOT_FOUND,
} from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import type { PriceRegion } from "../../../lib/currency/region-pricing";
import type { SessionDTO } from "../../../lib/session/types";
import {
  loadLatestUsdToBobRate,
  type Queryable,
} from "../../product-detail/lib/price-fx";
import { resolveUnitPrice } from "../../product-detail/lib/price-resolver";
import { bobEquivalentFromUsd } from "../../payments/lib/money";
import type {
  QuoteLineResult,
  QuoteResult,
  QuoteUnavailableCode,
} from "./contract";
import {
  addLineToSubtotal,
  totalFromSubtotalCents,
} from "./create-order-money";
import { isStoreCurrency } from "./create-order-party";

/**
 * Quote de solo lectura (AC-SF-05, AC-SF-06): resuelve el precio del servidor
 * con los MISMOS helpers que `createOrder` y no escribe una sola fila.
 *
 * D4 variante C: la tasa USD→BOB se carga solo cuando alguna línea la necesita.
 * Un quote USD con líneas manuales/USD-cost no falla por falta de tasa; BOB sí la
 * exige (prerrequisito de go-live). Una línea que el resolver no puede cotizar
 * queda `unavailable` (no tumba el quote).
 */

export type QuoteOrderLineInput = {
  variantId: string;
  quantity: number;
  inputData?: Record<string, unknown>;
};

export type QuoteOrderInput = {
  lines: QuoteOrderLineInput[];
  currency: string;
  session: SessionDTO | null;
  region?: PriceRegion;
};

export type QuoteOrderDeps = {
  pool: Queryable;
};

const UNAVAILABLE_CODES: ReadonlySet<string> = new Set<QuoteUnavailableCode>([
  "VARIANT_UNAVAILABLE",
  "VARIANT_PRICE_INCOMPLETE",
  "PRICE_CURRENCY_INVALID",
]);

/** Código de línea no disponible, o `null` si el error no es de disponibilidad/precio. */
function unavailableCodeFor(code: string): QuoteUnavailableCode | null {
  // No revelar si la variante existe: "no encontrada" se ve igual que "no disponible".
  if (code === VARIANT_NOT_FOUND) return "VARIANT_UNAVAILABLE";
  return UNAVAILABLE_CODES.has(code) ? (code as QuoteUnavailableCode) : null;
}

export async function quoteOrder(
  deps: QuoteOrderDeps,
  input: QuoteOrderInput,
): Promise<QuoteResult> {
  if (!isStoreCurrency(input.currency)) {
    throw new BusinessError("PRICE_CURRENCY_INVALID");
  }
  const currency = input.currency;

  // La vista BOB exige tasa vigente USD→BOB (precio base USD convertido con
  // bobEquivalentFromUsd). USD no: la tasa se usa solo si una línea derivada
  // necesita convertir un costo en BOB (`fxRateUsed`).
  const viewRate =
    currency === "BOB" ? await loadLatestUsdToBobRate(deps.pool) : null;
  if (currency === "BOB" && viewRate === null) {
    throw new BusinessError(FX_RATE_MISSING);
  }

  const lines: QuoteLineResult[] = [];
  let subtotalCents = 0;
  let fxRateUsed: string | null = null;

  for (const line of input.lines) {
    let priced;
    try {
      // El precio base es siempre USD; la vista Bs se calcula después con la tasa vigente.
      priced = await resolveUnitPrice({
        variantId: line.variantId,
        session: input.session,
        currency: "USD",
        region: input.region,
        pool: deps.pool,
      });
    } catch (error) {
      if (!(error instanceof BusinessError)) throw error;
      // La tasa ausente es del servidor, no de la línea: corta el quote entero.
      if (error.code === FX_RATE_MISSING) throw error;
      const code = unavailableCodeFor(error.code);
      if (code === null) throw error;
      lines.push({ variantId: line.variantId, status: "unavailable", code });
      continue;
    }

    if (priced.fxRateUsed !== null) fxRateUsed = priced.fxRateUsed;

    const unitAmountUsd = priced.amount;
    const usdLine = addLineToSubtotal(
      subtotalCents,
      unitAmountUsd,
      line.quantity,
    );
    subtotalCents = usdLine.nextSubtotalCents;
    const unitPrice =
      currency === "BOB"
        ? bobEquivalentFromUsd(unitAmountUsd, viewRate as string)
        : unitAmountUsd;
    const lineTotal =
      currency === "BOB"
        ? bobEquivalentFromUsd(usdLine.lineTotal, viewRate as string)
        : usdLine.lineTotal;
    lines.push({
      variantId: line.variantId,
      status: "priced",
      unitPrice,
      lineTotal,
    });
  }

  const totalUsd = totalFromSubtotalCents(subtotalCents);
  const total =
    currency === "BOB"
      ? bobEquivalentFromUsd(totalUsd, viewRate as string)
      : totalUsd;
  return {
    currency,
    subtotal: total,
    total,
    // USD sin conversión no necesita tasa: `null` es un valor de contrato válido.
    fxRateToBob: currency === "BOB" ? viewRate : fxRateUsed,
    lines,
  };
}
