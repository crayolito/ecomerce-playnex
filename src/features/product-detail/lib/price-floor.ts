import "server-only";
import { PRICE_BELOW_COST } from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import { compareDecimal } from "./price-decimal";

/** Piso único: con costo conocido, el precio resuelto nunca baja de ese costo (misma moneda). */
export function assertNotBelowCost(amount: string, costInSameCurrency: string | null): void {
  if (costInSameCurrency === null) return;
  if (compareDecimal(amount, costInSameCurrency) < 0) {
    throw new BusinessError(PRICE_BELOW_COST);
  }
}
