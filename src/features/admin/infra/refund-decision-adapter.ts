import "server-only";
import type { PoolClient } from "pg";
import { approveRefundRequest } from "../../payments/lib/approve-refund";
import { adminMarkRefundDone } from "../../payments/lib/refunds";
import { rejectRefundRequest } from "../../payments/lib/reject-refund";
import type { RefundDecisionPort } from "../ports/refund-decision-port";

/**
 * POR QUÉ esta dependencia: el dinero (lock `orders → refunds`, `wallet_ledger`,
 * `wallets`, outbox en `jobs` y audit `refund.*`) lo mueve Pagos. Admin no
 * recalcula montos ni escribe ledger; solo invoca dentro de su TX.
 */
export const refundDecisionAdapter: RefundDecisionPort<PoolClient> = {
  approve: (client, input) => approveRefundRequest(client, input),
  reject: (client, input) => rejectRefundRequest(client, input),
  markDone: (client, input) => adminMarkRefundDone(client, input),
};
