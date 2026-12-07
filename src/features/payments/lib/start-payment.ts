import "server-only";
import type { Pool, PoolClient } from "pg";
import { START_PAYMENT_FAILED } from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import type {
  StartPaymentCommand,
  StartPaymentPort,
  StartPaymentResult,
} from "../../checkout/lib/ports";
import { createPayment } from "./create-payment";

export type StartPaymentDeps = {
  pool: Pick<Pool, "connect" | "query">;
};

/**
 * Adaptador real de StartPaymentPort: persiste payments con amount_bob.
 * Adapters de proveedor (Binance/QR/wallet debit) se enchufan en unidades posteriores.
 */
export function createStartPaymentPort(deps: StartPaymentDeps): StartPaymentPort {
  return {
    async start(command: StartPaymentCommand): Promise<StartPaymentResult> {
      const client = await deps.pool.connect();
      try {
        await client.query("BEGIN");
        const payment = await createPayment(client, {
          orderId: command.orderId,
          methodCode: command.methodCode,
          quotedAmount: command.amount,
          quotedCurrency: command.currency,
          userId: command.userId,
          expiresAt: command.expiresAt,
          correlationId: command.correlationId,
        });
        await client.query("COMMIT");
        return { ok: true, providerRef: payment.providerRef };
      } catch (err) {
        try {
          await client.query("ROLLBACK");
        } catch {
          /* original manda */
        }
        if (err instanceof BusinessError) {
          return { ok: false, code: err.code, retryable: false };
        }
        return { ok: false, code: START_PAYMENT_FAILED, retryable: true };
      } finally {
        client.release();
      }
    },
  };
}

/** Variante in-TX para tests / confirmaciones que ya tienen client. */
export async function startPaymentInTx(
  client: PoolClient,
  command: StartPaymentCommand,
): Promise<StartPaymentResult> {
  try {
    const payment = await createPayment(client, {
      orderId: command.orderId,
      methodCode: command.methodCode,
      quotedAmount: command.amount,
      quotedCurrency: command.currency,
      userId: command.userId,
      expiresAt: command.expiresAt,
      correlationId: command.correlationId,
    });
    return { ok: true, providerRef: payment.providerRef };
  } catch (err) {
    if (err instanceof BusinessError) {
      return { ok: false, code: err.code, retryable: false };
    }
    return { ok: false, code: START_PAYMENT_FAILED, retryable: true };
  }
}
