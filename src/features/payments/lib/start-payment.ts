import "server-only";
import type { Pool, PoolClient } from "pg";
import {
  PAYMENT_METHOD_DISABLED,
  START_PAYMENT_FAILED,
  WALLET_NOT_FOR_GUEST,
} from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import { readCloudinaryUploadConfig } from "../../../lib/cloudinary/sign-upload";
import type {
  StartPaymentCommand,
  StartPaymentPort,
  StartPaymentResult,
} from "../../checkout/lib/ports";
import { getCachedPaymentCredentials } from "../application/payment-credentials-cache";
import { getCachedPublishedPaymentQr } from "../application/published-payment-qr-cache";
import type { ResolvedPaymentMethodCredentials } from "../application/resolve-payment-credentials";
import {
  isPaymentMethodAvailable,
  resolveCheckoutMode,
  type PaymentCheckoutMode,
} from "../domain/method-registry";
import { type EnvLike } from "./binance-config";
import { createBinancePayClient } from "./binance-client";
import { isBinanceSapiConfigured } from "./binance-sapi-config";
import { allocateBinanceSapiCharge } from "./binance-sapi-charge";
import { payWithWallet } from "./confirm-payment";
import { createPayment } from "./create-payment";
import { ManualQrBobAdapter } from "./qr-bob";

export type StartPaymentDeps = {
  pool: Pick<Pool, "connect" | "query">;
  env?: EnvLike;
};

export type FixedQrSnapshot = {
  mode: "fixed_qr";
  qrVersionId: string;
  version: number;
  publicId: string;
  format: string;
  sha256: string;
};

export type BinanceCheckoutAvailability = {
  mode: PaymentCheckoutMode;
  available: boolean;
  fixedQr: FixedQrSnapshot | null;
  resolvedCredentials: ResolvedPaymentMethodCredentials | null;
};

async function loadPublishedFixedQr(
  db: PoolClient,
): Promise<FixedQrSnapshot | null> {
  const row = await getCachedPublishedPaymentQr("binance_pay", { db });
  if (!row) return null;
  return {
    mode: "fixed_qr",
    qrVersionId: row.id,
    version: row.version,
    publicId: row.publicId,
    format: row.format,
    sha256: row.sha256,
  };
}

/**
 * Disponibilidad E1/AC-PC-21 de binance_pay según modo:
 * - fixed_qr: QR published+verificado, Cloudinary configurado y credenciales
 *   SAPI completas (fail-closed: sin SAPI no hay verificación automática).
 * - api: juego completo de credenciales resueltas (DB/env); keyring roto → disabled.
 */
export async function resolveBinancePayCheckoutAvailability(
  db: PoolClient,
  env: EnvLike = process.env,
  opts: { mode?: PaymentCheckoutMode } = {},
): Promise<BinanceCheckoutAvailability> {
  const mode =
    opts.mode ?? resolveCheckoutMode("binance_pay", env) ?? "fixed_qr";

  if (mode === "fixed_qr") {
    const fixedQr = await loadPublishedFixedQr(db);
    const cloudinaryConfigured = readCloudinaryUploadConfig(env) !== null;
    const sapiConfigured = isBinanceSapiConfigured(env);
    const available =
      isPaymentMethodAvailable({
        methodCode: "binance_pay",
        mode,
        qrPublishedVerified: fixedQr !== null,
        cloudinaryConfigured,
        completeCredentials: false,
      }) && sapiConfigured;
    return { mode, available, fixedQr, resolvedCredentials: null };
  }

  const resolvedCredentials = await getCachedPaymentCredentials("binance_pay", {
    db,
    env,
  });
  const complete =
    resolvedCredentials.values !== null &&
    (resolvedCredentials.source === "database" ||
      resolvedCredentials.source === "environment");
  const available = isPaymentMethodAvailable({
    methodCode: "binance_pay",
    mode,
    qrPublishedVerified: false,
    cloudinaryConfigured: false,
    completeCredentials: complete,
  });
  return { mode, available, fixedQr: null, resolvedCredentials };
}

/**
 * Adaptador real de StartPaymentPort.
 * Binance fixed_qr: sin llamada a API; adjunta snapshot del QR publicado.
 * Binance api: apagado por defecto; exige credenciales completas.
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
  let binanceAvailability: BinanceCheckoutAvailability | null = null;
  if (command.methodCode === "binance_pay") {
    binanceAvailability = await resolveBinancePayCheckoutAvailability(client, env);
    const enabled = binanceAvailability.available;
    await client.query(
      `UPDATE payment_methods SET is_enabled = $1 WHERE code = 'binance_pay'`,
      [enabled],
    );
    if (!enabled) {
      return { ok: false, code: PAYMENT_METHOD_DISABLED, retryable: false };
    }
  }

  try {
    if (command.methodCode === "wallet") {
      if (!command.userId) throw new BusinessError(WALLET_NOT_FOR_GUEST);
      await payWithWallet(client, {
        orderId: command.orderId,
        userId: command.userId,
        quotedAmount: command.amount,
        expiresAt: command.expiresAt,
        correlationId: command.correlationId,
      });
      return { ok: true, providerRef: null };
    }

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
      // fixed_qr: no se llama a la API de Binance; snapshot del QR publicado en
      // la misma TX para que el pedido conserve la versión iniciada (AC-PC-19).
      if (binanceAvailability?.mode === "fixed_qr") {
        const snapshot = binanceAvailability.fixedQr;
        if (!snapshot) {
          return { ok: false, code: PAYMENT_METHOD_DISABLED, retryable: false };
        }
        const charge = await allocateBinanceSapiCharge(client, {
          paymentId: payment.paymentId,
          baseAmount: command.amount,
          correlationId: command.correlationId,
        });
        await client.query(
          `UPDATE payments
           SET amount_expected = $2::numeric,
               note_code = $3,
               raw_confirmation = $4::jsonb,
               provider_ref = NULL,
               checkout_url = NULL,
               updated_at = now()
           WHERE id = $1`,
          [
            payment.paymentId,
            charge.amountExpected,
            charge.noteCode,
            JSON.stringify(snapshot),
          ],
        );
        return { ok: true, providerRef: null };
      }

      const config = binanceAvailability?.resolvedCredentials?.values ?? null;
      if (!config) {
        return { ok: false, code: PAYMENT_METHOD_DISABLED, retryable: false };
      }
      const binance = createBinancePayClient(
        config,
        undefined,
        command.correlationId,
      );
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
