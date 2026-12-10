import "server-only";
import { FX_RATE_MISSING, VARIANT_NOT_FOUND } from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import type { SessionDTO } from "../../../lib/session/types";
import {
  loadLatestUsdToBobRate,
  type Queryable,
} from "../../product-detail/lib/price-fx";
import { resolveUnitPrice } from "../../product-detail/lib/price-resolver";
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
 * Una línea que el resolver no puede cotizar queda `unavailable` (no tumba el
 * quote); sin tasa USD→BOB vigente falla con `FX_RATE_MISSING` (503).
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

  const fxRateToBob = await loadLatestUsdToBobRate(deps.pool);
  if (fxRateToBob === null) throw new BusinessError(FX_RATE_MISSING);

  const lines: QuoteLineResult[] = [];
  let subtotalCents = 0;

  for (const line of input.lines) {
    let priced;
    try {
      priced = await resolveUnitPrice({
        variantId: line.variantId,
        session: input.session,
        currency,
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

    const { nextSubtotalCents, lineTotal } = addLineToSubtotal(
      subtotalCents,
      priced.amount,
      line.quantity,
    );
    subtotalCents = nextSubtotalCents;
    lines.push({
      variantId: line.variantId,
      status: "priced",
      unitPrice: priced.amount,
      lineTotal,
    });
  }

  const total = totalFromSubtotalCents(subtotalCents);
  return {
    currency,
    subtotal: total,
    total,
    fxRateToBob,
    lines,
  };
}
