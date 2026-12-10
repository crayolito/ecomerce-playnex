import "server-only";
import type { PoolClient } from "pg";

/**
 * Lotes de importación de stock propio (specs/admin U3, design §5/§6.2).
 *
 * El lote y sus unidades se escriben en la MISMA transacción que abre el
 * orquestador: si algo falla no queda lote huérfano ni conteos a medias.
 * `errors` guarda `{row, reason, detail?}` estructural, nunca el valor importado.
 */

export type StockBatchCounters = {
  totalRows: number;
  validRows: number;
  rejectedRows: number;
  errors: ReadonlyArray<{ row: number; reason: string; detail?: string }>;
};

/** Inserta la fila del lote con contadores en cero; se finaliza antes del COMMIT. */
export async function insertStockBatch(
  client: PoolClient,
  input: { variantId: string; filename: string | null; actorUserId: string },
): Promise<{ id: string }> {
  const result = await client.query<{ id: string }>(
    `INSERT INTO stock_import_batches (variant_id, filename, created_by)
     VALUES ($1::uuid, $2, $3::uuid)
     RETURNING id::text AS id`,
    [input.variantId, input.filename, input.actorUserId],
  );
  return { id: result.rows[0].id };
}

/** Deja en el lote los contadores finales dentro de la misma TX (AC-INV-8). */
export async function finalizeStockBatch(
  client: PoolClient,
  batchId: string,
  counters: StockBatchCounters,
): Promise<void> {
  await client.query(
    `UPDATE stock_import_batches
        SET total_rows = $2, valid_rows = $3, rejected_rows = $4, errors = $5::jsonb
      WHERE id = $1::uuid`,
    [
      batchId,
      counters.totalRows,
      counters.validRows,
      counters.rejectedRows,
      // Sin contenido: solo forma del rechazo (fila + motivo + detalle estructural).
      JSON.stringify(counters.errors),
    ],
  );
}
