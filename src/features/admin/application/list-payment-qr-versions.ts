import "server-only";
import { z } from "zod";
import { maskEmail } from "../../../lib/pii/mask-email";
import type { ActionResult } from "../data/admin-mutation";
import {
  listPaymentQrVersionsPage,
  type QrHistoryPage,
} from "../data/payment-config-repository";
import {
  actionFailure,
  authorizePaymentAdmin,
  validationFailure,
  type PaymentActionDepsBase,
} from "./payment-config-action-guard";

const ACTION = "payment_config.qr.list_versions";
export const PAYMENT_QR_HISTORY_PAGE_SIZE = 20;

const listSchema = z
  .object({
    methodCode: z.enum(["binance_pay"]),
    cursor: z.number().int().min(1).max(1_000_000).optional(),
  })
  .strict();

export type ListPaymentQrVersionsDeps = PaymentActionDepsBase;

/**
 * Historial admin paginado server-side 20/página con cursor de versión (U5.5).
 * DTO allowlist; nunca incluye secretos ni URLs externas.
 */
export async function listPaymentQrVersions(
  raw: unknown,
  deps: ListPaymentQrVersionsDeps,
): Promise<ActionResult<QrHistoryPage>> {
  try {
    await authorizePaymentAdmin(deps, ACTION);
    const parsed = listSchema.safeParse(raw ?? {});
    if (!parsed.success) throw validationFailure(parsed.error);
    const page = await listPaymentQrVersionsPage(deps.pool, {
      methodCode: parsed.data.methodCode,
      cursorVersion: parsed.data.cursor ?? null,
      limit: PAYMENT_QR_HISTORY_PAGE_SIZE,
      maskEmail,
    });
    return { ok: true, data: page };
  } catch (error) {
    return actionFailure(error, ACTION);
  }
}
