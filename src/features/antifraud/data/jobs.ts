import "server-only";
import type { Queryable } from "../../product-detail/lib/price-fx";

export type FraudJob = {
  queue: "fulfillment" | "fraud";
  type: "order.release" | "fraud.delay";
};

/**
 * Encola salida del gate. Idempotente por `dedup_key`: si ya existe el job
 * (vivo o terminado) no duplica el `order.release` (AC-G1/G4).
 * El caller tiene el pedido bloqueado (`FOR UPDATE`), así que el chequeo
 * previo no compite contra otra evaluación del mismo pedido.
 * El payload lleva SOLO ids (AC-P1).
 */
export async function enqueueFraudJob(
  db: Queryable,
  input: {
    type: FraudJob["type"];
    orderId: string;
    paymentId: string | null;
    decisionId?: string | null;
    runAt: Date;
    via?: "normal" | "delay" | "approve";
    releasedAt: Date;
  },
): Promise<boolean> {
  const dedupKey =
    input.type === "order.release"
      ? `order.release:${input.orderId}`
      : `fraud.delay:${input.orderId}`;

  const existing = await db.query<{ id: string }>(
    `SELECT id FROM jobs WHERE dedup_key = $1 LIMIT 1`,
    [dedupKey],
  );
  if (existing.rows.length > 0) return false;

  const payload =
    input.type === "order.release"
      ? {
          orderId: input.orderId,
          paymentId: input.paymentId,
          releasedAt: input.releasedAt.toISOString(),
          via: input.via ?? "normal",
        }
      : {
          orderId: input.orderId,
          paymentId: input.paymentId,
          decisionId: input.decisionId ?? null,
        };

  await db.query(
    `INSERT INTO jobs (queue, type, payload, run_at, dedup_key)
     VALUES ($1, $2, $3::jsonb, $4::timestamptz, $5)`,
    [
      input.type === "order.release" ? "fulfillment" : "fraud",
      input.type,
      JSON.stringify(payload),
      input.runAt.toISOString(),
      dedupKey,
    ],
  );
  return true;
}

/** Existe job `order.release` para el pedido (pendiente, procesando o listo)? */
export async function hasReleaseJob(
  db: Queryable,
  orderId: string,
): Promise<boolean> {
  const result = await db.query<{ id: string }>(
    `SELECT id FROM jobs
     WHERE queue = 'fulfillment' AND type = 'order.release' AND dedup_key = $1
     LIMIT 1`,
    [`order.release:${orderId}`],
  );
  return result.rows.length > 0;
}

/** Cancela el `fraud.delay` vivo del pedido (resolución aprobada/rechazada). */
export async function cancelDelayJob(
  db: Queryable,
  orderId: string,
): Promise<number> {
  const result = await db.query(
    `UPDATE jobs
     SET status = 'done', finished_at = now()
     WHERE dedup_key = $1 AND status IN ('pending', 'processing')`,
    [`fraud.delay:${orderId}`],
  );
  return result.rowCount ?? 0;
}
