/**
 * Fixtures compartidos de los tests de `webhook_events` (U2 de
 * `secretos-en-reposo`). Vive fuera de `*.test.ts` para no ejecutarse como
 * archivo de test y para que el scrub y la retención usen los MISMOS helpers:
 * dos formas de insertar la misma fila harían que los asserts midan cosas
 * distintas.
 */
import { createHash, randomUUID } from "node:crypto";
import type { PoolClient } from "pg";

/** Rol de la app que corre en producción/QA (el que NO debe poder borrar). */
export const APP_ROLE = "playnex_app_qa";

/** sha256 de los bytes UTF-8 exactos, la semántica de `digestWebhookBody`. */
export function sha256Hex(text: string): string {
  return createHash("sha256").update(Buffer.from(text, "utf8")).digest("hex");
}

/** Código SQLSTATE de un error de PG sin `any` ni casts. */
export function errorCode(err: unknown): string | null {
  if (typeof err === "object" && err !== null && "code" in err) {
    return typeof err.code === "string" ? err.code : null;
  }
  return null;
}

/**
 * Fila de `webhook_events` con fechas relativas explícitas al fixture (nunca
 * reloj simulado: la ventana de retención se mide contra `now()` en SQL).
 */
export async function insertEvent(
  client: PoolClient,
  opts: {
    rawBody: string | null;
    payload: string | null;
    receivedDaysAgo: number;
    processed: boolean;
    processingError?: string | null;
  },
): Promise<string> {
  const r = await client.query<{ id: string }>(
    `INSERT INTO webhook_events
       (source, event_id, raw_body, payload, received_at, processed_at, processing_error)
     VALUES ('vemper', $1, $2, $3,
             now() - ($4::int * interval '1 day'),
             CASE WHEN $5::boolean THEN now() - interval '1 day' ELSE NULL END,
             $6)
     RETURNING id`,
    [
      `u2-${randomUUID()}`,
      opts.rawBody,
      opts.payload,
      opts.receivedDaysAgo,
      opts.processed,
      opts.processingError ?? null,
    ],
  );
  return r.rows[0].id;
}

/** Árbol completo de la tabla: sirve para probar idempotencia fila a fila. */
export function snapshot(client: PoolClient) {
  return client.query<{ row: Record<string, unknown> }>(
    `SELECT to_jsonb(w) AS row FROM webhook_events w ORDER BY id`,
  );
}
