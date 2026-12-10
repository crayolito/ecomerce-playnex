import "server-only";
import type { Queryable } from "../../db/queryable";
import type { WalletDTO, WalletLedgerEntryDTO } from "../dto/types";

const PAGE_SIZE = 25;
const BIGINT_MAX = BigInt("9223372036854775807");

/**
 * Cursor de ledger: entero no negativo dentro del rango de `bigint`. Un valor
 * manipulado (`1e20`, `abc`) no debe llegar a `$2::bigint` (500): se ignora y
 * se sirve la primera página.
 */
function parseWalletCursor(raw: string | null | undefined): string | null {
  if (!raw || !/^\d{1,19}$/.test(raw)) return null;
  const value = BigInt(raw);
  return value <= BIGINT_MAX ? value.toString() : null;
}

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
  const cursor = parseWalletCursor(cursorRaw);

  const balanceResult = await db.query<BalanceRow>(
    `SELECT COALESCE(w.balance, 0)::text AS balance FROM wallets w WHERE w.user_id = $1`,
    [userId],
  );
  const balance = balanceResult.rows[0]?.balance ?? "0.00";

  const ledgerResult = await db.query<LedgerRow>(
    // `wallet_ledger.id` CALIFICADO: `ORDER BY id` resolvería al alias `id::text`
    // y ordenaría lexicográficamente (99 > 104), rompiendo el cursor.
    `SELECT id::text AS id, entry_type, amount::text AS amount,
            balance_after::text AS balance_after, note, created_at
       FROM wallet_ledger
      WHERE user_id = $1 AND ($2::bigint IS NULL OR id < $2::bigint)
      ORDER BY wallet_ledger.id DESC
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
