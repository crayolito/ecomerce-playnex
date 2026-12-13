import type { Queryable } from "./db";

/**
 * Outbox de los correos de pedido (AC-EM-15/16/17). El `INSERT` corre en la
 * MISMA TX del cambio de estado de entrega; el envío real lo hace el worker
 * `order-email` (Checkout). El payload no lleva `to`, ni token, ni variables:
 * solo el evento y el pedido, para que un `jobs` comprometido no exponga PII.
 */
export const ORDER_EMAIL_QUEUE = "email";

export type OrderEmailEvent = "pedido.manual_pendiente" | "pedido.automatico_listo";

/** Dedup por evento + pedido: un segundo release no duplica el correo. */
export function orderEmailDedupKey(event: OrderEmailEvent, orderId: string): string {
  return `email:${event}:${orderId}`;
}

/**
 * `INSERT … ON CONFLICT DO NOTHING` apoyado en `uq_jobs_dedup` (parcial sobre
 * `pending`/`processing`): `true` si encoló, `false` si ya había uno vivo.
 * Un job `done`/`dead` deja de ocupar la clave y permite re-encolar (deliberado).
 */
export async function insertOrderEmailJob(
  db: Queryable,
  input: { event: OrderEmailEvent; orderId: string },
): Promise<boolean> {
  const result = await db.query(
    `INSERT INTO jobs (queue, type, payload, run_at, dedup_key)
     VALUES ($1, $2, $3::jsonb, now(), $4)
     ON CONFLICT DO NOTHING`,
    [
      ORDER_EMAIL_QUEUE,
      input.event,
      JSON.stringify({ event: input.event, orderId: input.orderId }),
      orderEmailDedupKey(input.event, input.orderId),
    ],
  );
  return (result.rowCount ?? 0) > 0;
}
