import type { Queryable } from "../../entrega";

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

export type ProviderRequestSummary = {
  id: string;
  createdAt: string;
  method: string;
  endpoint: string;
  statusCode: number | null;
  durationMs: number | null;
  /** Ya redactado al escribir; nunca se re-leen los payloads. */
  error: string | null;
};

/**
 * Últimas llamadas al proveedor para la tarjeta de `/admin/proveedores` (E-1).
 *
 * AC-E1.1: la proyección es una allowlist — `request_payload`/`response_payload`
 * NO se seleccionan (pueden traer credenciales de la línea), así que no hay
 * forma de que se filtren aunque cambie la UI.
 * AC-E1.2: una sola query acotada por proveedor (sin N+1 por request).
 */
export async function listRecentProviderRequests(
  db: Queryable,
  provider: string,
  limit = 20,
): Promise<ProviderRequestSummary[]> {
  const result = await db.query<{
    id: string;
    created_at: Date;
    method: string;
    endpoint: string;
    status_code: number | null;
    duration_ms: number | null;
    error: string | null;
  }>(
    `SELECT id, created_at, method, endpoint, status_code, duration_ms, error
       FROM provider_requests
      WHERE provider = $1
      ORDER BY created_at DESC
      LIMIT $2`,
    [provider, Math.min(20, Math.max(1, limit))],
  );
  return result.rows.map((row) => ({
    id: row.id,
    createdAt: row.created_at.toISOString(),
    method: row.method,
    endpoint: row.endpoint,
    statusCode: row.status_code,
    durationMs: row.duration_ms,
    error: row.error,
  }));
}
