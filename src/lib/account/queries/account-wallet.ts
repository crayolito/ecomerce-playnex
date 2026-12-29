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

type BalanceRow = { balance_usd: string };
// `ck_ledger_currency` guarantees exactly one pair of columns per row.
type LedgerRow = {
  id: string;
  entry_type: string;
  note: string | null;
  created_at: Date | string;
} & (
  | { amount: null; balance_after: null; amount_usd: string; balance_after_usd: string }
  | { amount: string; balance_after: string; amount_usd: null; balance_after_usd: null }
);

/**
 * Billetera de solo lectura (AC-P7, enmienda 2): saldo + ledger propio.
 * `balanceUsd` es string; el cliente nunca hace aritmética con floats.
 * Cursor: `id` del último movimiento (`id DESC`, bigint serializado como string).
 */
export async function loadAccountWallet(
  db: Queryable,
  userId: string,
  cursorRaw?: string | null,
): Promise<WalletDTO> {
  const cursor = parseWalletCursor(cursorRaw);

  const balanceResult = await db.query<BalanceRow>(
    `SELECT COALESCE(w.balance_usd, 0)::text AS balance_usd FROM wallets w WHERE w.user_id = $1`,
    [userId],
  );
  const balanceUsd = balanceResult.rows[0]?.balance_usd ?? "0.00";

  const ledgerResult = await db.query<LedgerRow>(
    // `wallet_ledger.id` CALIFICADO: `ORDER BY id` resolvería al alias `id::text`
    // y ordenaría lexicográficamente (99 > 104), rompiendo el cursor.
    `SELECT id::text AS id, entry_type, amount::text AS amount,
            balance_after::text AS balance_after,
            amount_usd::text AS amount_usd, balance_after_usd::text AS balance_after_usd,
            note, created_at
       FROM wallet_ledger
      WHERE user_id = $1 AND ($2::bigint IS NULL OR id < $2::bigint)
      ORDER BY wallet_ledger.id DESC
      LIMIT $3`,
    [userId, cursor, PAGE_SIZE],
  );

  const ledger: WalletLedgerEntryDTO[] = ledgerResult.rows.map((row) => ({
    id: row.id,
    type: row.entry_type,
    createdAt: new Date(row.created_at).toISOString(),
    ref: row.note,
    ...(row.amount_usd !== null
      ? { kind: "usd" as const, amountUsd: row.amount_usd, balanceAfterUsd: row.balance_after_usd }
      : { kind: "historical" as const, amountBob: row.amount, balanceAfterBob: row.balance_after }),
  }));

  const nextCursor = ledger.length === PAGE_SIZE ? ledger[ledger.length - 1].id : null;
  return { balanceUsd, ledger, nextCursor };
}
