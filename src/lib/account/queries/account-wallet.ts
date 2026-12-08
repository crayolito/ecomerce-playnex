import "server-only";
import type { Queryable } from "../../db/queryable";
import type { WalletDTO, WalletLedgerEntryDTO } from "../dto/types";

const PAGE_SIZE = 25;

type BalanceRow = { balance: string };
type LedgerRow = {
  id: string;
  entry_type: string;
  amount: string;
  balance_after: string;
  note: string | null;
  created_at: Date | string;
};

/**
 * Billetera de solo lectura (AC-P7, enmienda 2): saldo + ledger propio.
 * `balance` es string; el cliente nunca hace aritmética con floats.
 * Cursor: `id` del último movimiento (`id DESC`, bigint serializado como string).
 */
export async function loadAccountWallet(
  db: Queryable,
  userId: string,
  cursorRaw?: string | null,
): Promise<WalletDTO> {
  const cursor = cursorRaw && /^\d+$/.test(cursorRaw) ? cursorRaw : null;

  const balanceResult = await db.query<BalanceRow>(
    `SELECT COALESCE(w.balance, 0)::text AS balance FROM wallets w WHERE w.user_id = $1`,
    [userId],
  );
  const balance = balanceResult.rows[0]?.balance ?? "0.00";

  const ledgerResult = await db.query<LedgerRow>(
    `SELECT id::text AS id, entry_type, amount::text AS amount,
            balance_after::text AS balance_after, note, created_at
       FROM wallet_ledger
      WHERE user_id = $1 AND ($2::bigint IS NULL OR id < $2::bigint)
      ORDER BY id DESC
      LIMIT $3`,
    [userId, cursor, PAGE_SIZE],
  );

  const ledger: WalletLedgerEntryDTO[] = ledgerResult.rows.map((row) => ({
    id: row.id,
    type: row.entry_type,
    amount: row.amount,
    balanceAfter: row.balance_after,
    createdAt: new Date(row.created_at).toISOString(),
    ref: row.note,
  }));

  const nextCursor = ledger.length === PAGE_SIZE ? ledger[ledger.length - 1].id : null;
  return { balance, ledger, nextCursor };
}
