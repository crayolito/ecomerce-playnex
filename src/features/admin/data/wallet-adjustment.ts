import type { PoolClient } from "pg";
import { IDEMPOTENCY_CONFLICT, INSUFFICIENT_WALLET, INTERNAL_ERROR } from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import type { AdminActor, MutationOutcome } from "./admin-mutation";
import { lockModerableCustomer } from "./customers";

const PG_CHECK_VIOLATION = "23514";

export type WalletAdjustmentDirection = "credit" | "debit";

export type WalletAdjustmentDTO = {
  userId: string;
  balanceBefore: string;
  balanceAfter: string;
  ledgerId: string;
};

export type WalletAdjustmentCommandInput = {
  userId: string;
  direction: WalletAdjustmentDirection;
  /** Decimal canónico con 2 decimales (`25.50`). */
  amount: string;
  note: string;
  idempotencyKey: string;
};

type ExistingLedgerRow = {
  ledgerId: string;
  userId: string;
  amount: string;
  balanceBefore: string;
  balanceAfter: string;
  note: string | null;
};

type InsertedLedgerRow = {
  ledgerId: string;
  balanceAfter: string;
};

function toCents(decimal: string): number {
  const [whole, fraction = ""] = decimal.split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0").slice(0, 2));
}

function isCheckViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { code?: unknown }).code === PG_CHECK_VIOLATION
  );
}

/**
 * Ajuste manual admin de saldo (spec admin.wallet.adjust). Corre dentro de la TX
 * de `runAdminMutation`: bloquea al cliente y su billetera, valida idempotencia
 * en `wallet_ledger` e inserta el asiento; el trigger aplica el saldo y su CHECK
 * frena el sobregiro.
 */
export async function adjustCustomerWallet(
  client: PoolClient,
  input: WalletAdjustmentCommandInput,
  actor: AdminActor,
): Promise<MutationOutcome<WalletAdjustmentDTO>> {
  await lockModerableCustomer(client, input.userId, actor);

  await client.query(
    `INSERT INTO wallets (user_id, balance) VALUES ($1, 0)
     ON CONFLICT (user_id) DO NOTHING`,
    [input.userId],
  );

  const wallet = await client.query<{ balance: string }>(
    `SELECT balance::numeric(14,2)::text AS balance
       FROM wallets
      WHERE user_id = $1
      FOR UPDATE`,
    [input.userId],
  );
  const locked = wallet.rows[0];
  if (!locked) throw new BusinessError(INTERNAL_ERROR);
  const balanceBefore = locked.balance;

  const signedAmount = input.direction === "credit" ? input.amount : `-${input.amount}`;
  const ledgerKey = `admin_adjustment:${input.userId}:${input.idempotencyKey}`;

  const existing = await client.query<ExistingLedgerRow>(
    `SELECT id::text AS "ledgerId",
            user_id::text AS "userId",
            amount::numeric(14,2)::text AS "amount",
            (balance_after - amount)::numeric(14,2)::text AS "balanceBefore",
            balance_after::numeric(14,2)::text AS "balanceAfter",
            note
       FROM wallet_ledger
      WHERE idempotency_key = $1`,
    [ledgerKey],
  );
  const prior = existing.rows[0];
  if (prior) {
    if (
      prior.userId !== input.userId ||
      prior.amount !== signedAmount ||
      prior.note !== input.note
    ) {
      throw new BusinessError(IDEMPOTENCY_CONFLICT);
    }
    return {
      entityId: input.userId,
      before: { balance_bob: prior.balanceBefore },
      after: {
        balance_bob: prior.balanceAfter,
        ledger_id: prior.ledgerId,
        direction: input.direction,
        amount: input.amount,
      },
      data: {
        userId: input.userId,
        balanceBefore: prior.balanceBefore,
        balanceAfter: prior.balanceAfter,
        ledgerId: prior.ledgerId,
      },
    };
  }

  if (input.direction === "debit" && toCents(balanceBefore) < toCents(input.amount)) {
    throw new BusinessError(INSUFFICIENT_WALLET);
  }

  let inserted: InsertedLedgerRow;
  try {
    const result = await client.query<InsertedLedgerRow>(
      `INSERT INTO wallet_ledger (
         user_id, entry_type, amount, idempotency_key, note, created_by
       ) VALUES (
         $1, 'admin_adjustment', $2::numeric, $3, $4, $5
       )
       RETURNING id::text AS "ledgerId",
                 balance_after::numeric(14,2)::text AS "balanceAfter"`,
      [input.userId, signedAmount, ledgerKey, input.note, actor.userId],
    );
    const row = result.rows[0];
    if (!row) throw new BusinessError(INTERNAL_ERROR);
    inserted = row;
  } catch (error) {
    if (isCheckViolation(error)) throw new BusinessError(INSUFFICIENT_WALLET);
    throw error;
  }

  const data: WalletAdjustmentDTO = {
    userId: input.userId,
    balanceBefore,
    balanceAfter: inserted.balanceAfter,
    ledgerId: inserted.ledgerId,
  };
  return {
    entityId: input.userId,
    before: { balance_bob: balanceBefore },
    after: {
      balance_bob: data.balanceAfter,
      ledger_id: data.ledgerId,
      direction: input.direction,
      amount: input.amount,
    },
    data,
  };
}
