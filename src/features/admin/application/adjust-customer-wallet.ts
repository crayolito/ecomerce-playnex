import { z } from "zod";
import { IDEMPOTENCY_CONFLICT } from "../../../lib/errors/codes";
import {
  runAdminMutation,
  type ActionResult,
  type AdminDeps,
} from "../data/admin-mutation";
import {
  adjustCustomerWallet as applyAdjustment,
  type WalletAdjustmentDTO,
} from "../data/wallet-adjustment";

export type { WalletAdjustmentDTO };

export type AdjustCustomerWalletInput = {
  userId: string;
  direction: "credit" | "debit";
  amountUsd: string;
  note: string;
  idempotencyKey: string;
};

const MAX_AMOUNT_CENTS = 99_999_999;

function toCents(decimal: string): number {
  const [whole, fraction = ""] = decimal.split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0").slice(0, 2));
}

const amountSchema = z
  .string()
  .trim()
  .regex(/^\d{1,6}(?:\.\d{1,2})?$/)
  .refine((value) => {
    const cents = toCents(value);
    return cents > 0 && cents <= MAX_AMOUNT_CENTS;
  })
  .transform((value) => {
    const [whole, fraction = ""] = value.split(".");
    return `${whole.replace(/^0+(?=\d)/, "")}.${fraction.padEnd(2, "0")}`;
  });

const inputSchema = z.strictObject({
  userId: z.uuid(),
  direction: z.enum(["credit", "debit"]),
  amountUsd: amountSchema,
  note: z.string().trim().min(1).max(200),
  idempotencyKey: z.uuid(),
});

/**
 * Ajuste manual de saldo por admin (S2): validación estricta, autorización,
 * rate limit, TX atómica con ledger + auditoría e idempotencia.
 */
export async function adjustCustomerWallet(
  deps: AdminDeps,
  raw: unknown,
): Promise<ActionResult<WalletAdjustmentDTO>> {
  return runAdminMutation(deps, raw, {
    action: "admin.wallet.adjust",
    entityType: "wallet",
    invalidate: null,
    schema: inputSchema,
    errorCodes: { conflict: IDEMPOTENCY_CONFLICT },
    mutate: (client, input, actor) => applyAdjustment(client, input, actor),
  });
}
