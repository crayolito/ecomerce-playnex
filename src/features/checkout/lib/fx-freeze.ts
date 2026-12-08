import "server-only";
import { FX_RATE_MISSING } from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";

/**
 * Congela la tasa vigente en el pedido. Null → fail-closed sin escrituras (caller).
 */
export function freezeFxRateToBob(rate: string | null): string {
  if (rate === null) {
    throw new BusinessError(FX_RATE_MISSING);
  }
  return rate;
}
