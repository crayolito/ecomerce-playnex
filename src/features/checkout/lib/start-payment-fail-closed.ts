import "server-only";
import { START_PAYMENT_FAILED } from "../../../lib/errors/codes";
import type { StartPaymentPort } from "./ports";

/**
 * Binding Pagos diferido: nunca finge paid; falla tipado y deja el pedido pending_payment.
 */
export const failClosedStartPayment: StartPaymentPort = {
  async start() {
    return { ok: false, code: START_PAYMENT_FAILED, retryable: true };
  },
};
