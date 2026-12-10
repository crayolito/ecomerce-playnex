import "server-only";
import type { Pool, PoolClient } from "pg";
import { PAYMENT_METHOD_DISABLED, START_PAYMENT_FAILED } from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import type {
  StartPaymentCommand,
  StartPaymentPort,
  StartPaymentResult,
} from "../../checkout/lib/ports";
import { type EnvLike, loadBinancePayConfig } from "./binance-config";
import { createBinancePayClient } from "./binance-client";
import { createPayment } from "./create-payment";
import { ManualQrBobAdapter } from "./qr-bob";

export type StartPaymentDeps = {
  pool: Pick<Pool, "connect" | "query">;
  env?: EnvLike;
};

/**
 * Adaptador real de StartPaymentPort.
 * Binance: solo si env completo; sin credenciales → método disabled, no stub PAID.
 */
export function createStartPaymentPort(deps: StartPaymentDeps): StartPaymentPort {
  return {
    async start(command: StartPaymentCommand): Promise<StartPaymentResult> {
      const client = await deps.pool.connect();
      try {
        await client.query("BEGIN");
        const result = await startPaymentInTx(client, command, deps.env);
        await client.query("COMMIT");
        return result;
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

export async function startPaymentInTx(
  client: PoolClient,
  command: StartPaymentCommand,
  env: EnvLike = process.env,
): Promise<StartPaymentResult> {
  if (command.methodCode === "binance_pay") {
    const config = loadBinancePayConfig(env);
    if (!config) {
      await client.query(
        `UPDATE payment_methods SET is_enabled = false WHERE code = 'binance_pay'`,
      );
      return { ok: false, code: PAYMENT_METHOD_DISABLED, retryable: false };
    }
    await client.query(
      `UPDATE payment_methods SET is_enabled = true WHERE code = 'binance_pay'`,
    );
  }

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

    if (command.methodCode === "binance_pay") {
      const config = loadBinancePayConfig(env);
      if (!config) {
        return { ok: false, code: PAYMENT_METHOD_DISABLED, retryable: false };
      }
      const binance = createBinancePayClient(config);
      const created = await binance.createOrder({
        merchantTradeNo: payment.paymentId.replace(/-/g, "").slice(0, 32),
        fiatAmount: payment.amountExpected,
        currency: "USD",
        description: `Order ${command.publicCode}`,
      });
      await client.query(
        `UPDATE payments
         SET provider_ref = $2,
             checkout_url = $3,
             raw_confirmation = $4::jsonb,
             updated_at = now()
         WHERE id = $1`,
        [
          payment.paymentId,
          created.prepayId,
          created.checkoutUrl,
          JSON.stringify({
            fiatCurrency: "USD",
            fiatAmount: payment.amountExpected,
            create: created.raw,
            // settlement: P5 NO VERIFICADO
          }),
        ],
      );
      return { ok: true, providerRef: created.prepayId };
    }

    // QR BOB v1 manual: el payload determinístico se persiste en la MISMA TX (AC-SF-12).
    if (command.methodCode === "qr_bob") {
      const intent = await new ManualQrBobAdapter().createPaymentIntent({
        paymentId: payment.paymentId,
        amountBob: payment.amountBob,
      });
      await client.query(
        `UPDATE payments
         SET qr_payload = $2,
             provider_ref = $3,
             updated_at = now()
         WHERE id = $1`,
        [payment.paymentId, intent.displayPayload, intent.providerRef],
      );
      return { ok: true, providerRef: intent.providerRef };
    }

    return { ok: true, providerRef: payment.providerRef };
  } catch (err) {
    if (err instanceof BusinessError) {
      return { ok: false, code: err.code, retryable: false };
    }
    return { ok: false, code: START_PAYMENT_FAILED, retryable: true };
  }
}
