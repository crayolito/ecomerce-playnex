import type { Queryable } from "../../entrega/data/db";

/**
 * Una fila por intento HTTP (`provider_requests`, INV-11): sin claves, sin
 * headers, sin bodies. `error` llega ya redactado (`describeFailure`).
 */
export type ProviderRequestRecord = {
  providerOrderId: string | null;
  provider: string;
  method: string;
  /** Ruta + query construida por nosotros; nunca la URL con credenciales. */
  endpoint: string;
  statusCode: number | null;
  durationMs: number | null;
  correlationId: string | null;
  error: string | null;
};

export async function insertProviderRequest(
  db: Queryable,
  record: ProviderRequestRecord,
): Promise<void> {
  await db.query(
    `INSERT INTO provider_requests
       (provider_order_id, provider, method, endpoint, status_code, duration_ms, correlation_id, error)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      record.providerOrderId,
      record.provider,
      record.method,
      record.endpoint,
      record.statusCode,
      record.durationMs,
      record.correlationId,
      record.error,
    ],
  );
}

/** Callback para el adapter: registra el intento sin acoplarlo a la capa HTTP. */
export function providerRequestLogger(
  db: Queryable,
): (record: ProviderRequestRecord) => Promise<void> {
  return (record) => insertProviderRequest(db, record);
}
