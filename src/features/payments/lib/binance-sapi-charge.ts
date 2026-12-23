import "server-only";
import type { PoolClient } from "pg";
import { START_PAYMENT_FAILED } from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import { logEvent } from "../../../lib/log/app-log";
import {
  addUniqueAmountSuffix,
  generateNoteCode,
  pickUniqueAmountSuffix,
  suffixFromUniqueAmount,
  type RandomInt,
} from "./binance-sapi-amount";
import { normalizeExpectedAmount } from "./payment-amount";

/**
 * Asignación transaccional de monto único + código de nota para un pago
 * `binance_pay` (S3): lock de asignación, exclusión de pagos activos o creados
 * en las últimas 24 h, sin repetir monto ni código.
 *
 * Debe correr dentro de la TX que crea el pago: el lock es de transacción y si
 * se agotan los 999 montos se lanza START_PAYMENT_FAILED (el caller hace
 * ROLLBACK y no queda un pago con monto repetido).
 */

const MAX_CODE_ATTEMPTS = 16;
const ALLOCATION_LOCK_SQL = `SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`;
const ALLOCATION_LOCK_NAME = "binance_sapi:charge_allocation";

export type AllocatedBinanceSapiCharge = {
  amountExpected: string;
  noteCode: string;
};

export type AllocateBinanceSapiChargeInput = {
  paymentId: string;
  /** `orders.total` en 2 decimales (precio base). */
  baseAmount: string;
  /** Inyectable en tests; por defecto `crypto.randomInt`. */
  nextInt?: RandomInt;
  correlationId?: string;
};

type UsedRow = {
  amount_expected: string;
  note_code: string | null;
};

export async function allocateBinanceSapiCharge(
  db: PoolClient,
  input: AllocateBinanceSapiChargeInput,
): Promise<AllocatedBinanceSapiCharge> {
  await db.query(ALLOCATION_LOCK_SQL, [ALLOCATION_LOCK_NAME]);

  const used = await db.query<UsedRow>(
    `SELECT amount_expected::text AS amount_expected, note_code
     FROM payments
     WHERE method_code = 'binance_pay'
       AND id <> $1
       AND (status IN ('created', 'pending') OR created_at >= now() - interval '24 hours')`,
    [input.paymentId],
  );

  const usedAmounts = new Set<string>();
  const usedSuffixes = new Set<number>();
  const usedCodes = new Set<string>();
  for (const row of used.rows) {
    const amount = normalizeExpectedAmount(row.amount_expected);
    usedAmounts.add(amount);
    const suffix = suffixFromUniqueAmount(input.baseAmount, amount);
    if (suffix !== null) usedSuffixes.add(suffix);
    if (row.note_code !== null) usedCodes.add(row.note_code);
  }

  const suffix = pickUniqueAmountSuffix(usedSuffixes, input.nextInt);
  if (suffix === null) {
    logEvent("warn", "binance_amount_exhausted", {
      paymentId: input.paymentId,
      baseAmount: input.baseAmount,
      correlationId: input.correlationId,
    });
    throw new BusinessError(START_PAYMENT_FAILED);
  }
  const amountExpected = addUniqueAmountSuffix(input.baseAmount, suffix);
  if (usedAmounts.has(amountExpected)) {
    // Defensa: no debería ocurrir con la exclusión anterior; jamás repetir monto.
    logEvent("warn", "binance_amount_exhausted", {
      paymentId: input.paymentId,
      baseAmount: input.baseAmount,
      correlationId: input.correlationId,
    });
    throw new BusinessError(START_PAYMENT_FAILED);
  }

  let noteCode: string | null = null;
  for (let attempt = 0; attempt < MAX_CODE_ATTEMPTS; attempt += 1) {
    const candidate = generateNoteCode(input.nextInt);
    if (!usedCodes.has(candidate)) {
      noteCode = candidate;
      break;
    }
  }
  if (noteCode === null) {
    logEvent("warn", "binance_code_exhausted", {
      paymentId: input.paymentId,
      correlationId: input.correlationId,
    });
    throw new BusinessError(START_PAYMENT_FAILED);
  }

  const updated = await db.query<{ id: string }>(
    `UPDATE payments
     SET amount_expected = $2::numeric,
         note_code = $3,
         updated_at = now()
     WHERE id = $1
     RETURNING id`,
    [input.paymentId, amountExpected, noteCode],
  );
  if (!updated.rows[0]) throw new BusinessError(START_PAYMENT_FAILED);

  return { amountExpected, noteCode };
}
