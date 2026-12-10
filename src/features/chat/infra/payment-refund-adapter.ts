import "server-only";
import type { PoolClient } from "pg";
import {
  requestRefund,
  type RequestRefundResult,
} from "../../payments/lib/request-refund";
import type { OrderReleasePort } from "../../payments/ports/order-release-port";
import type {
  PaymentRefundPort,
  RefundRequestInput,
  RefundRequestResult,
} from "../ports/payment-refund-port";

/**
 * `PaymentRefundPort` sobre Pagos: el chat NO acredita ni calcula dinero, solo
 * delega la solicitud por ítem. El `guestWhatsapp` nunca se loguea.
 *
 * Pagos no abre TX: recibe el `PoolClient` del llamador y trabaja en su TX.
 */
export function createPaymentRefundPort(
  db: PoolClient,
  orderRelease: OrderReleasePort,
): PaymentRefundPort {
  return {
    async requestRefund(input: RefundRequestInput): Promise<RefundRequestResult> {
      const result: RequestRefundResult = await requestRefund(
        db,
        {
          conversationId: input.conversationId,
          orderId: input.orderId,
          orderItemId: input.orderItemId,
          reason: input.reason,
          requestedByUserId: input.requestedByUserId,
          guestWhatsapp: input.guestWhatsapp,
        },
        orderRelease,
      );
      return result;
    },
  };
}
