import type { ProviderCall } from "../domain/error-classification";

/**
 * Operaciones del contrato público de ZonaMovie que usa la v1
 * (`docs/proveedores/zonamovie-api.md`): crear líneas y leerlas. Renovar y
 * convertir quedan fuera (`specs/proveedores-renovaciones`).
 *
 * El body de cada respuesta viaja como `unknown`: el documento no publica el
 * JSON completo de `/plans`, `/lines` ni `/lines/{id}`, así que el mapeo a
 * columnas vive en la capa que lo conoce, nunca adivinado acá.
 */
export type ZonaMovieLineQuery = {
  page?: number;
  /** Máximo 200 según el contrato del proveedor. */
  perPage?: number;
  status?: "active" | "expired" | "disabled" | "banned" | "trial";
  expiringDays?: number;
  username?: string;
  ownerId?: string;
};

export type ZonaMovieCreateLineInput = {
  planId: number;
  /** `playnex:<order_item_id>`: clave de correlación para reconciliar. */
  notes: string;
  bouquetIds?: number[];
  /** Ventana de 10 min en el proveedor; el reintento reusa la MISMA. */
  idempotencyKey: string;
  correlationId: string;
};

export interface ZonaMovieClient {
  /** `GET /me` — usuario, saldo y permisos de la clave (preflight AC-V46). */
  me(): Promise<ProviderCall<unknown>>;
  /** `GET /credits` — saldo y movimientos en créditos. */
  credits(): Promise<ProviderCall<unknown>>;
  /** `GET /plans` — planes con precio en créditos, bouquets e `is_trial`. */
  plans(): Promise<ProviderCall<unknown>>;
  /** `GET /lines` — paginado; NO filtra por `notes` (scan del lado nuestro). */
  lines(query?: ZonaMovieLineQuery): Promise<ProviderCall<unknown>>;
  /** `GET /lines/{id}`; con `credentials:false` no pide permiso ni consume tope. */
  line(id: string, options?: { credentials?: boolean }): Promise<ProviderCall<unknown>>;
  /** `POST /lines` — cobra créditos; `Idempotency-Key` obligatoria. */
  createLine(input: ZonaMovieCreateLineInput): Promise<ProviderCall<unknown>>;
}
