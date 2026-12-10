import "server-only";
import type { PoolClient } from "pg";
import { adminConfirmQrBobPayment } from "../../payments/lib/qr-bob";
import type { QrConfirmPort } from "../ports/qr-confirm-port";

/**
 * POR QUÉ esta dependencia: la mutación de dinero (lock del pago, transición a
 * `confirmed`, `orders.paid`, job `order.paid` y audit `payments.qr_bob.confirm`)
 * es de Pagos. Admin solo la dispara dentro de su TX; no copia estados ni montos.
 */
export const qrConfirmAdapter: QrConfirmPort<PoolClient> = {
  confirmQrBob: (client, input) => adminConfirmQrBobPayment(client, input),
};
