import type { PoolClient } from "pg";
import { z } from "zod";
import { checkRateLimit } from "../../../lib/rate-limit/memory-rate-limit";
import {
  RateLimitedError,
  runAdminMutation,
  sanitizeIp,
  type ActionResult,
  type AdminDeps,
} from "../data/admin-mutation";
import type { QrConfirmPort } from "../ports/qr-confirm-port";

/** 60/h por actor, ADEMÁS del techo global de 30/min del orquestador (`se suman`). */
export const QR_CONFIRM_LIMIT = 60;
export const QR_CONFIRM_WINDOW_MS = 60 * 60 * 1000;

export type ConfirmQrPaymentDTO = {
  paymentId: string;
  orderId: string;
  alreadyConfirmed: boolean;
  outcome: "confirmed" | "late_confirmed";
  lateConfirmationId: string | null;
};

/**
 * Allowlist estricta (AC-SEC-5): solo `paymentId`. El monto JAMÁS llega del
 * cliente — Pagos usa `payments.amount_expected` de la DB. Un campo extra
 * (`amount`, `status`, …) lo rechaza el `strictObject` como `VALIDATION_FAILED`.
 */
const confirmQrInputSchema = z.strictObject({ paymentId: z.uuid() });

export function confirmQrBobPayment(
  deps: AdminDeps,
  port: QrConfirmPort<PoolClient>,
  raw: unknown,
): Promise<ActionResult<ConfirmQrPaymentDTO>> {
  return runAdminMutation(deps, raw, {
    action: "admin.qr_confirm",
    entityType: "payment",
    invalidate: null,
    schema: confirmQrInputSchema,
    mutate: async (client, input, actor) => {
      // La RL por acción corre después de sesión/rol/RL global y antes de tocar dinero.
      const limit = checkRateLimit({
        key: `admin:qr-confirm:${actor.userId}`,
        limit: QR_CONFIRM_LIMIT,
        windowMs: QR_CONFIRM_WINDOW_MS,
        clock: deps.clock,
      });
      if (!limit.allowed) throw new RateLimitedError(limit.retryAfterSec);

      // Pagos firma su audit de dinero con la misma IP saneada que el audit de Admin.
      const ip = sanitizeIp(await deps.getIp());
      const result = await port.confirmQrBob(client, {
        paymentId: input.paymentId,
        adminUserId: actor.userId,
        ip,
        correlationId: actor.correlationId ?? null,
      });
      return {
        entityId: result.paymentId,
        before: null,
        // Allowlist: ids, bandera y outcome, sin email, monto ni payload del QR.
        after: {
          orderId: result.orderId,
          alreadyConfirmed: result.alreadyConfirmed,
          outcome: result.outcome,
          lateConfirmationId: result.lateConfirmationId,
        },
        data: result,
      };
    },
  });
}
